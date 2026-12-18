// File: components/TableScreen.js
//
// SLIDE — table screen (wired to the live engine via useSlideGame).
// Header: SLIDE wordmark + hamburger (nav lives in the menu, no bottom bar).
// Round bar: WILD chip (left), ROUND x of 12 (center), SCORE (right). Compact.
//
// Seating model (human is always the bottom seat):
//   - Up to 3 opponents sit across the TOP row.
//   - A 4th opponent takes the LEFT seat; a 5th takes the RIGHT seat.
//   - Stock + your Discard live in the center "table" row.
//
// Turn loop: on your turn you DRAW (tap the stock, or any opponent's discard),
//   then either DISCARD (drag a card up) or SLIDE to go out. AI seats take their
//   turns automatically after a short "thinking" pause. The deck running out ends
//   the round. State persists every action, so a force-close resumes right here.
//
// Dealer is shown with an obvious border around their card area. When a player
//   slides, their fan flips to "SLID".

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, ScrollView, Alert, useWindowDimensions, Dimensions, Platform } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS, Easing } from 'react-native-reanimated';
import * as G from '../lib/slideGame';
import { ROUNDS, RANKS, isWild, meldType } from '../lib/slideRules';
import { useTheme, alpha, DEFAULT_PLAYER_NAMES } from '../theme/theme';
import { useSlideGame } from '../lib/useSlideGame';
import Svg, { Circle, Path } from 'react-native-svg';
import { useHinge } from 'expo-hinge';
import Card from './Card';
import CardBack from './CardBack';
import Hand from './Hand';
import DraggableDiscard from './DraggableDiscard';
import MenuOverlay from './MenuOverlay';
import MenuContent from './MenuContent';
import { CloseGlyph, BackGlyph } from './MenuGlyphs';

// --- Top-bar tuning knobs (tweak a value + reload) ---
const ROUND_NUDGE = -5; // vertical nudge for ROUND label, px. Negative = up.
const ROUND_SIZE = 10;  // font size of the ROUND label.
const OF_NUDGE = 0;     // horizontal nudge for "of", px. Negative = left, positive = right.
const NUM_NUDGE = 0;    // vertical nudge for the round numbers row, px. Negative = up.
const BTN_TEXT_NUDGE = -4; // optical lift for the button label — Outfit seats a touch low due to ascent headroom. Negative = up (more negative = higher in the button).
const CARD_ASPECT = 1.4;   // card height / width (matches Card.js viewBox 240×336)

// TEMP: live fold/geometry readout. Flip to false to hide it. Use it to see exactly
// what the device reports (window vs screen size, aspect, insets) when you fold into
// laptop posture, so we can trigger the folded layout off whatever reliably changes.
const SHOW_FOLD_DEBUG = false;

// Accent color (plain 6-digit hex) + opacity percentages used around the table.
const ACCENT = '#b03a2e';

// Dealer indicator border. Uses a THEME color token so it adapts to light/dark
// automatically. Change the token to restyle: 'inkSoft' (grey), 'ink' (matches
// the SCORE button), 'accent' (vermilion), 'gold', 'line'.
const DEALER_TOKEN = 'inkSoft'; // theme color key for the dealer border
const DEALER_OPACITY = 40;      // border opacity, %

// Precomputed so the discard-glow worklet never calls alpha() on the UI thread.
const DISCARD_GLOW = alpha(ACCENT, 12);

// =====================================================================
// LANDSCAPE TABLE LAYOUT — tuning knobs. Nudge each piece, then lock in.
// All px. Vertical knobs are translateY (negative = UP), so nudging one
// piece never reflows the others. Arrange freely, then freeze the numbers.
// =====================================================================

// Header center — the "Round X of 12" label and Parker's card:
const HEADER_LIFT = 0;   // move Round + Parker together. Negative = UP, positive = DOWN.
const PARKER_LIFT = 5;   // move Parker's card alone (its gap from the Round label). Negative = UP.

// Side seats (Sawyer + Emerson) — one shared row, always level with each other:
const SEAT_ROW_TOP = 160; // base distance below the top before SEAT_LIFT (raise = whole row lower).
const SEAT_EDGE = 40;     // base inset from the screen edges before SEAT_SPREAD.
const SEAT_LIFT = 100;    // raise BOTH seats together. Increase = UP (toward Parker).
const SEAT_SPREAD = -120; // push BOTH seats toward the edges. Increase = OUT toward edges.

// Center table (stock + discard pair):
const TABLE_LIFT = 20;    // move the stock+discard pair. Negative = UP, positive = DOWN.

// Bottom controls:
const MSG_LIFT = 20;      // move the message bubble. Negative = UP, positive = DOWN.
const ACTION_LIFT = 20;   // move the action button. Negative = UP, positive = DOWN.
const HAND_LIFT = 0;      // move YOUR hand. Negative = UP, positive = DOWN.

// Opponent cards (Parker + Sawyer + Emerson share these — fixed so all three are
// IDENTICAL regardless of dash vs card, slid vs not, or the first-slider band.
// "Room for SLID" is always reserved, so a panel never grows when its player slides.
const OPP_CARD_W = 94;   // width of every opponent card.
const OPP_CARD_H = 90;   // height of every opponent card. Min safe ~86; below that the card art clips.

// =====================================================================
// LANDSCAPE PROPORTIONAL LAYOUT — every piece as a fraction {x,y,w,h} of the
// safe-area frame (designed in the SLIDE Landscape Designer). Positions map
// into width×height at runtime, so the board fills the Duo and adapts to any
// screen (simulators, tent mode) without hardcoded pixels. The legacy *_LIFT /
// SEAT_* / OPP_CARD_* knobs above are now unused and get removed in a cleanup.
// =====================================================================
const LS = {
  logo:    { x: 0.035, y: 0.02,  w: 0.11, h: 0.08 },
  wild:    { x: 0.225, y: 0.02,  w: 0.125, h: 0.075 },  // widened (was 0.09) for the Wild label + rank
  round:   { x: 0.40,  y: 0.02,  w: 0.20,  h: 0.075 },
  score:   { x: 0.65,  y: 0.02,  w: 0.125, h: 0.075 },  // widened + shifted left so its right edge stays put
  menu:    { x: 0.915, y: 0.10,  w: 0.045, h: 0.062 },
  parker:  { x: 0.385, y: 0.163, w: 0.23, h: 0.30 },
  sawyer:  { x: 0.035, y: 0.163, w: 0.23, h: 0.30 },
  emerson: { x: 0.735, y: 0.163, w: 0.23, h: 0.30 },
  table:   { x: 0.35,  y: 0.493, w: 0.30, h: 0.28 },
  message: { x: 0.03,  y: 0.568, w: 0.28, h: 0.13 },
  action:  { x: 0.69,  y: 0.568, w: 0.28, h: 0.13 },
  hand:    { x: 0.03,  y: 0.78,  w: 0.94, h: 0.22 },
};
// Temporary: outline every landscape box so we can confirm positions on-device.
const LS_DEBUG = false;

// Hamburger dock alignment — the HB is anchored into the right safe-area inset
// band (where the clock + wifi/battery cluster sits). These two knobs walk it
// onto the status icon: LEFT_NUDGE shifts it left toward the wifi circle (as a
// fraction of frame width), TOP sets its vertical position (fraction of frame
// height, larger = lower). Nudge and reload; everything else is locked.
const LS_MENU_LEFT_NUDGE = 0.005;
const LS_MENU_TOP = 0.0575;     // HUD band vertical CENTER (backing card y0.0135 + h0.088/2) — the
                                // hamburger is centered on this so it sits in line with the HUD row.
const LS_MENU_BTN_H = 36;       // menuBtn height (burger 14 + paddingV 10×2 + border) for centering
const LS_MENU_STRIP_GAP = 10;   // vertical gap between the stacked control-strip buttons
// Inner open screen only: points to drop the hamburger (and the ✕/‹ strip under it)
// below the top edge so it clears the system wifi/clock cluster. iOS doesn't expose
// the wifi glyph's Y, so this is the one number to tune from a screenshot / on-device.
const LS_INNER_HAM_TOP = 129;
// Inner open screen only: points to drop the menu PANEL's top edge (bottom stays put,
// so the panel just gets shorter up top). Cover-screen panel is unaffected.
const LS_INNER_PANEL_TOP_DROP = 20;
// Landscape menu PANEL — symmetric margins from the mockup: the panel is centered in the content
// area (frame minus the control strip), with equal left/right and equal top/bottom gaps.
const LS_PANEL_MH = 0.06;       // even L/R margin, fraction of content (frame) width
const LS_PANEL_MV = 0.10;       // even T/B margin, fraction of frame height
// Rotation with the reserved strip on the LEFT: the menu panel's top-right crowds
// the X button, so nudge the whole panel left and down (fractions of frame W/H).
const LS_PANEL_BDX = 0.07;
const LS_PANEL_BDY = 0.055;

// The largest hand any round produces: the biggest deal (+1 for the drawn card
// held before discarding). The landscape hand is sized for this worst case so the
// cards stay ONE consistent size every round instead of shrinking as the deal grows.
const MAX_HAND_CARDS = ROUNDS.reduce((m, r) => Math.max(m, r.deal), 0) + 1;

// Tablet portrait packs the hand looser than phone/landscape (0.62): a smaller factor
// => wider cards at the worst-case (round-12) deal, which sets the fixed size used every
// round. 0.54 bumps the round-12 card ~19% (74→~88pt on an iPad mini) while the visible
// sliver stays ~45pt, so overlapped cards read exactly as before, just larger graphics.
const TAB_PT_PACKING = 0.54;

function handCardSize(count, available, maxW = 82, packing = 0.62) {
  const cardW = Math.min(maxW, Math.max(54, available / (count * packing)));
  const totalFlat = cardW * count;
  const overlap = totalFlat > available ? (totalFlat - available) / (count - 1) : 18;
  return { cardW, overlap: Math.min(overlap, cardW * 0.55) };
}

const TRAY_RETURN_Y = 58;   // drag a scratch card down this far (or flick down) to send it back to your hand
const TRAY_DISCARD_UP = 90; // drag a scratch card UP this far (or flick up) to discard it straight from the tray
const TRAY_FLICK_V = 800;
const TRAY_MOVE = { duration: 150 }; // a neighbour easing to its new slot on reorder
const TRAY_DROP = { duration: 150 }; // the grabbed card settling into its slot on release

// Which set-aside stack (if any) sits under window-x `x`. ranges is [{l,r,gi}];
// returns that stack's group index, or -1 for "none — empty space / new stack".
function groupAtX(ranges, x, y) {
  'worklet';
  if (!ranges) return -1;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (x >= r.l && x <= r.r && (y == null || r.t == null || (y >= r.t && y <= r.b))) return r.gi;
  }
  return -1;
}

// A card inside a scratch stack — absolutely positioned, easing to its slot when the
// stack reorders. While grabbed it follows the finger and layers by its LIVE slot (so the
// neighbour sliding over rides on top), popping clear only when lifted up out of the row.
function StackCard({ card, index, cardW, cardH, step, grabbedId, grabStartX, tx, ty, selected, outId }) {
  const posX = useSharedValue(index * step);
  useEffect(() => { posX.value = withTiming(index * step, TRAY_MOVE); }, [index, step]);
  // Selection "stand up" (lay-down mode): tap a tray card to pop it up, exactly like
  // the hand, so you can lay a meld straight from the scratch tray.
  const lift = useSharedValue(0);
  useEffect(() => { lift.value = withTiming(selected ? -Math.round(cardW * 0.3) : 0, TRAY_MOVE); }, [selected, cardW]);
  const aStyle = useAnimatedStyle(() => {
    const isGrabbed = grabbedId.value === card.id;
    const lifted = isGrabbed && ty.value < -20; // lifted up to carry → pop clearly on top
    // Selection only lifts the card UP — it keeps its natural left-to-right layer
    // (like the hand), so a selected card rises BEHIND its right neighbour and you can
    // tap straight through the row instead of the raised card covering the next one.
    return {
      zIndex: lifted ? 999 : index * 2,
      // Hidden while this card is being re-parented to another stack / the hand, so it
      // doesn't flash at its old slot before the new layout commits.
      opacity: (outId && outId.value === card.id && !isGrabbed) ? 0 : 1,
      transform: [
        { translateX: isGrabbed ? grabStartX.value + tx.value : posX.value },
        { translateY: (isGrabbed ? ty.value : 0) + lift.value },
        { scale: isGrabbed ? 1.06 : 1 },
      ],
    };
  });
  return (
    <Animated.View style={[styles.stackCard, { width: cardW, height: cardH }, aStyle]}>
      <Card rank={card.rank} suit={card.suit} width={cardW} />
    </Animated.View>
  );
}

// One scratch stack — a little hand of its own. A single pan gesture picks the card under
// your finger and live-reorders within the stack as you drag sideways (so it feels exactly
// like your hand); on release it moves the card onto another stack, starts a new stack in
// empty space, or sends it back to your hand.
function AsideGroup({ gi, cards, cardW, step, hotColor, hoverGroup, hoverIndex, trayDrag, asideRanges, onReorderWithin, onTrayAction, onGroupLayout, selectable, selectedIds, onToggleSelect, canDiscard, discardGuard, onDiscard, onDiscardBlocked, posStyle }) {
  const n = cards.length;
  const ids = cards.map((c) => c.id);
  const selSet = {};
  (selectedIds || []).forEach((id) => { selSet[id] = true; });
  const cardH = Math.round(cardW * CARD_ASPECT);
  const width = (n - 1) * step + cardW + 4; // + border
  const grabStartIdx = useSharedValue(-1);
  const liveIdx = useSharedValue(-1);

  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .activeOffsetY([-6, 6])
    .onBegin((e) => {
      let i = Math.floor(e.x / step);
      if (i < 0) i = 0;
      if (i > n - 1) i = n - 1;
      grabStartIdx.value = i;
    })
    .onStart(() => {
      const i = grabStartIdx.value;
      trayDrag.id.value = ids[i];
      trayDrag.startX.value = i * step;
      trayDrag.tx.value = 0; trayDrag.ty.value = 0; trayDrag.ret.value = 0;
      liveIdx.value = i;
    })
    .onUpdate((e) => {
      trayDrag.tx.value = e.translationX;
      trayDrag.ty.value = e.translationY;
      const returning = e.translationY > TRAY_RETURN_Y;
      trayDrag.ret.value = returning ? 1 : 0;
      const g2 = returning ? -2 : groupAtX(asideRanges.value, e.absoluteX);
      hoverGroup.value = g2;
      if (g2 === gi) {
        // Over its own stack: live-reorder as the finger crosses half-slots — the hand feel.
        let target = grabStartIdx.value + Math.round(e.translationX / step);
        if (target < 0) target = 0;
        if (target > n - 1) target = n - 1;
        if (target !== liveIdx.value) {
          liveIdx.value = target;
          runOnJS(onReorderWithin)(trayDrag.id.value, target);
        }
      } else if (g2 >= 0) {
        // Over another stack: remember where it would insert, for the drop.
        const ranges = asideRanges.value;
        let rl = 0;
        for (let i = 0; i < ranges.length; i++) { if (ranges[i].gi === g2) { rl = ranges[i].l; break; } }
        let hi = Math.round((e.absoluteX - rl) / step);
        hoverIndex.value = hi < 0 ? 0 : hi;
      }
    })
    .onEnd((e) => {
      const flickDown = e.velocityY > TRAY_FLICK_V && Math.abs(e.velocityY) > Math.abs(e.velocityX);
      const up = -e.translationY;
      const flungUp = e.velocityY < -TRAY_FLICK_V && Math.abs(e.velocityY) > Math.abs(e.velocityX) && e.translationY < 0;
      const gid = trayDrag.id.value;
      const g2 = groupAtX(asideRanges.value, e.absoluteX);
      hoverGroup.value = -2;
      if (e.translationY > TRAY_RETURN_Y || flickDown) {
        trayDrag.id.value = ''; trayDrag.ret.value = 0; trayDrag.outId.value = gid;
        runOnJS(onTrayAction)(gid, 'return', -1, 0);
      } else if (canDiscard && (up >= TRAY_DISCARD_UP || flungUp)) {
        // Flicked / dragged UP toward the discard — discard straight from the tray,
        // whatever stack sits under the finger horizontally (so an edge card works too).
        if (discardGuard) {
          trayDrag.id.value = ''; // holding a layable meld: don't burn it; the screen asks first
          if (onDiscardBlocked) runOnJS(onDiscardBlocked)(gid);
        } else {
          trayDrag.id.value = ''; trayDrag.outId.value = gid;
          if (onDiscard) runOnJS(onDiscard)(gid);
        }
      } else if (g2 >= 0 && g2 !== gi) {
        trayDrag.id.value = ''; trayDrag.outId.value = gid;
        runOnJS(onTrayAction)(gid, 'move', g2, hoverIndex.value);
      } else if (g2 < 0) {
        trayDrag.id.value = ''; trayDrag.outId.value = gid;
        runOnJS(onTrayAction)(gid, 'new', -1, 0, e.absoluteX, e.absoluteY); // pulled into empty space → stack at the drop X + row
      } else {
        // Own stack (already reordered live): ease the grabbed card the last bit into its slot.
        const slotX = liveIdx.value * step;
        trayDrag.ty.value = withTiming(0, TRAY_DROP);
        trayDrag.tx.value = withTiming(slotX - trayDrag.startX.value, TRAY_DROP, (fin) => {
          if (fin) { trayDrag.id.value = ''; trayDrag.tx.value = 0; }
        });
      }
      grabStartIdx.value = -1; liveIdx.value = -1;
    });

  // In lay-down mode, a tap (no drag) on a tray card toggles it for the lay-down,
  // picking the card under the finger the same way the drag does. Raced with the pan
  // so a tap selects and a drag still reorders/moves — exactly like the hand.
  const tap = Gesture.Tap()
    .maxDistance(18)
    .onEnd((e) => {
      let i = Math.floor(e.x / step);
      if (i < 0) i = 0;
      if (i > n - 1) i = n - 1;
      runOnJS(onToggleSelect)(ids[i]);
    });
  const gesture = (selectable && onToggleSelect) ? Gesture.Race(tap, pan) : pan;

  const hot = useAnimatedStyle(() => ({
    borderColor: hoverGroup.value === gi ? hotColor : 'transparent',
    // Lift the stack holding the dragged card above its neighbours, so the card stays
    // visible as it's carried across other stacks.
    zIndex: (trayDrag.id.value !== '' && grabStartIdx.value >= 0) ? 50 : 1,
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        onLayout={(e) => { const { x, y, width: w, height: h } = e.nativeEvent.layout; onGroupLayout(gi, x, w, y, h); }}
        style={[styles.trayGroup, { width, height: cardH + 4 }, posStyle, hot]}
      >
        {cards.map((c, idx) => (
          <StackCard
            key={c.id}
            card={c}
            index={idx}
            cardW={cardW}
            cardH={cardH}
            step={step}
            grabbedId={trayDrag.id}
            grabStartX={trayDrag.startX}
            tx={trayDrag.tx}
            ty={trayDrag.ty}
            outId={trayDrag.outId}
            selected={!!selSet[c.id]}
          />
        ))}
      </Animated.View>
    </GestureDetector>
  );
}

function Hamburger({ color, scale = 1 }) {
  const s = (v) => Math.round(v * scale);
  return (
    <View style={[styles.burger, { width: s(20), height: s(14) }]}>
      <View style={[styles.burgerBar, { backgroundColor: color, height: Math.max(2, s(2)) }]} />
      <View style={[styles.burgerBarMid, { backgroundColor: color, height: Math.max(2, s(2)), width: s(13) }]} />
      <View style={[styles.burgerBar, { backgroundColor: color, height: Math.max(2, s(2)) }]} />
    </View>
  );
}

function WildChip({ rank, theme, onLayout, compact, labelFont, rankFont, height }) {
  if (compact) {
    return (
      <View onLayout={onLayout} style={[styles.wildChipLs, height ? { height } : null, { borderColor: theme.accent }]}>
        <Text style={[styles.wildLabelLs, labelFont ? { fontSize: labelFont } : null, { color: theme.accent }]}>Wild</Text>
        <Text style={[styles.wildRankLs, rankFont ? { fontSize: rankFont, includeFontPadding: false } : null, { color: theme.accent }]}>{rank}</Text>
      </View>
    );
  }
  return (
    <View onLayout={onLayout} style={[styles.wildChip, { borderColor: theme.accent }]}>
      <Text style={[styles.wildLabel, { color: theme.accent }]}>Wild</Text>
      <Text style={[styles.wildRank, { color: theme.accent }]}>{rank}</Text>
    </View>
  );
}

// One AI opponent: name, fanned hand (or SLID), own discard. Dealer gets a border.
// Drawn as a vector graphic (ink circle + white "D" path), not text in a circle,
// so the mark is centered by construction and never shifts with font rendering.
function DealerBadge({ theme, style, size }) {
  const dim = size || 22;
  return (
    <Svg width={dim} height={dim} viewBox="0 0 100 100" style={style}>
      <Circle cx={50} cy={50} r={50} fill={theme.ink} />
      <Path
        d="M28,26 H50 C64,26 72,37 72,50 C72,63 64,74 50,74 H28 Z M42,40 H48 C55,40 59,44 59,50 C59,56 55,60 48,60 H42 Z"
        fill="#ffffff"
        fillRule="evenodd"
      />
    </Svg>
  );
}

function OpponentPanel({ player, theme, isDealer, isTurn, onDraw, drawable, compact, fill, cardW, nameSize, dealerSize, maxPanelW, dealerBadgeStyle, centerBody = false }) {
  // Border WIDTH is constant so the panel never changes size between turns; the
  // active turn shows an accent border. The dealer is marked with the D chip.
  const borderColor = isTurn ? theme.accent : theme.line;
  // Landscape "fill" mode: the panel fills its absolutely-sized box and every
  // inner size (card, name, status) scales from the box, so the three seats stay
  // identical and grow with the screen. Portrait/compact keep the fixed sizes.
  const dCardW = fill ? cardW : (compact ? 24 : (cardW || 46));
  const pad = fill ? Math.max(4, Math.round(nameSize * 0.45)) : 0;
  const radius = fill ? Math.max(8, Math.round(dCardW * 0.18)) : 0;
  return (
    <View
      style={[
        styles.oppPanel,
        compact && !fill && styles.oppPanelLs,
        // maxWidth override: styles.oppPanel caps the panel at 148pt. That cap is why
        // widening the seat box never widened the visible backdrop, and why the capped
        // panel sat left-aligned (off-center). In fill mode let the panel fill its box up
        // to maxPanelW (the seat width on tablet); default 148 keeps the Duo unchanged.
        // centerBody: match the name→card gap to the bottom padding so the card graphic
        // sits centered in the space below the name band (tablet). Default keeps the Duo gap.
        fill && { flex: 0, width: '100%', maxWidth: maxPanelW || 148, height: '100%', paddingVertical: pad, paddingHorizontal: pad, gap: centerBody ? pad : Math.round(pad * 0.6), borderRadius: radius, justifyContent: 'space-between' },
        { borderColor, backgroundColor: theme.card },
      ]}
    >
      {isDealer ? <DealerBadge theme={theme} style={dealerBadgeStyle || styles.dealerBadgeOpp} size={dealerSize || (fill ? Math.round(dCardW * 0.47) : undefined)} /> : null}
      {player.slid ? (
        // A slid player gets the solid crimson name band — the single, clear
        // "this player went out" signal (no separate badge).
        // Negative margins pull it flush to the panel's inner edges.
        <View style={[styles.oppNameBand, (compact || fill) && styles.oppNameBandLs, fill && { marginTop: -pad, marginHorizontal: -pad, paddingVertical: Math.round(pad * 0.5) }, { backgroundColor: theme.accent }]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.oppName, (compact || fill || nameSize) && styles.oppNameLs, nameSize ? { fontSize: nameSize } : null, { color: theme.card }]}>
            {player.name}
          </Text>
        </View>
      ) : (
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.oppName, (compact || fill || nameSize) && styles.oppNameLs, nameSize ? { fontSize: nameSize } : null, { color: theme.ink }]}>
          {player.name}
        </Text>
      )}

      {fill ? (
        // Landscape fill: the discard card fills the panel below the name and is
        // vertically centered so the top and bottom gaps match. A slid player's
        // top discard is still live (pickable), so we DON'T cover it — the slid
        // status shows as the "S" badge in the panel's top-left corner instead.
        <View style={{ flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' }}>
          {/* Treated exactly like the player's own discard pile: when a card is
              present it shows the card alone (no offset outline hugging it), and when
              empty a card-sized box with an em-dash marks the slot. */}
          {player.discard ? (
            <DraggableDiscard card={player.discard} width={dCardW} drawable={drawable} onDraw={onDraw} />
          ) : (
            <View style={{ width: dCardW, height: Math.round(dCardW * 1.4), borderWidth: 1, borderRadius: Math.round(dCardW * 0.12), borderColor: theme.line, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={[styles.oppDash, { fontSize: Math.round(dCardW * 0.5), color: theme.inkSoft }]}>—</Text>
            </View>
          )}
        </View>
      ) : compact ? (
        <>
          <View style={styles.oppStatusSlotLs}>
            {player.slid ? (
              <Text style={[styles.oppStatusLs, { color: theme.ok }]}>Slid ✓</Text>
            ) : null}
          </View>
          <View style={[styles.oppDiscard, styles.oppDiscardLs, { borderColor: theme.line }]}>
            {player.discard ? (
              <DraggableDiscard card={player.discard} width={dCardW} drawable={drawable} onDraw={onDraw} />
            ) : (
              <Text style={[styles.oppDash, { color: theme.inkSoft }]}>—</Text>
            )}
          </View>
        </>
      ) : (
        <>
          {/* Matches landscape: no fan — just the discard. Card alone when present
              (no offset outline), a card-sized box with an em-dash when empty. The
              red name band above already signals a slid player. */}
          <View style={{ alignItems: 'center', justifyContent: 'center', width: '100%', paddingTop: 2 }}>
            {player.discard ? (
              <DraggableDiscard card={player.discard} width={dCardW} drawable={drawable} onDraw={onDraw} />
            ) : (
              <View style={{ width: dCardW, height: Math.round(dCardW * 1.4), borderWidth: 1, borderRadius: Math.round(dCardW * 0.12), borderColor: theme.line, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={[styles.oppDash, { fontSize: Math.round(dCardW * 0.5), color: theme.inkSoft }]}>—</Text>
              </View>
            )}
          </View>
        </>
      )}
    </View>
  );
}

// Round-end / game-over results. Score-only: tap anywhere to close. This is an
// in-tree absolute overlay (NOT a native <Modal>) on purpose — a transparent
// iOS Modal can leave a native layer that swallows the first touch on the view
// underneath after it dismisses, which was killing the footer's Next Round
// button. As a plain View it just unmounts, so the board is instantly live.
function ResultOverlay({ state, theme, onDismiss, shift = 0, shiftY = 0, tablet = false, uik = 1, cardW = 0 }) {
  const isOver = state.phase === 'gameOver';
  const snap = state.roundSnapshots[state.roundSnapshots.length - 1];
  const standings = G.standings(state);

  const rows = isOver
    ? standings.map((s) => ({ name: s.name, primary: s.total }))
    : (snap
        ? snap.players
            .map((p, i) => ({
              name: p.name,
              primary: p.score,
              base: snap.mult > 1 && !p.slid ? p.score / snap.mult : null,
              total: state.players[i].totalScore,
              slid: p.slid,
            }))
            .sort((a, b) => a.total - b.total) // lowest total on top — climbing the board
        : []);

  // Tablet: bigger type + a wider card (the same scaling the tap-SCORE modal uses), since the
  // end-of-hand scores read small on the big screen. R scales per device via uik; the numeric
  // columns widen with the font so bigger totals don't clip.
  const R = (v) => Math.round(v * uik);
  const bigTitle = tablet ? { fontSize: R(28) } : null;
  const bigSub = tablet ? { fontSize: R(22), marginBottom: R(18) } : null;
  const bigName = tablet ? { fontSize: R(22) } : null;
  const bigTotal = tablet ? { fontSize: R(22), width: R(60) } : null;
  const bigPts = tablet ? { fontSize: R(20), width: R(58) } : null;
  const bigPrefix = tablet ? { fontSize: R(18), width: R(62) } : null;
  const bigHint = tablet ? { fontSize: R(16), marginTop: R(20) } : null;

  // Rendered identically to the tap-SCORE modal: a native full-screen Modal that
  // centres on the raw screen, then nudged onto the BOARD's centre by the same
  // `shift` (lsCenterShift). This guarantees the end-of-hand popup lands in the
  // exact same spot as the Scores modal.
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={[styles.overlay, { backgroundColor: theme.overlay }]} onPress={onDismiss}>
        <View style={[styles.resultCard, cardW ? { width: cardW, maxWidth: cardW } : null, tablet && { padding: 22 }, { backgroundColor: theme.paper, borderColor: theme.line, transform: [{ translateX: shift }, { translateY: shiftY }] }]}>
          <Text style={[styles.resultTitle, bigTitle, { color: theme.ink }]}>
            {isOver ? `${standings[0].name} wins!` : `Round ${snap ? snap.round : ''} complete`}
          </Text>
          {!isOver && snap ? (
            <Text style={[styles.resultSub, bigSub, { color: theme.inkSoft }]}>
              Wild was {snap.wild}{snap.mult > 1 ? `  ·  ×${snap.mult}` : ''}
            </Text>
        ) : (
          <Text style={[styles.resultSub, bigSub, { color: theme.inkSoft }]}>Final standings — low score wins</Text>
        )}

        <View style={styles.resultRows}>
          {rows.map((r, i) => (
            <View key={i} style={[styles.resultRow, tablet && { paddingVertical: 14 }, { borderColor: theme.line }]}>
              <Text style={[styles.resultName, bigName, { color: theme.ink }]} numberOfLines={1}>
                {i === 0 ? '★ ' : ''}{r.name}
              </Text>
              {isOver ? (
                <Text style={[styles.colTotal, bigTotal, { color: theme.ink }]} numberOfLines={1}>{r.primary}</Text>
              ) : (
                <>
                  <Text style={[styles.colPrefix, bigPrefix, { color: theme.inkSoft }]} numberOfLines={1}>
                    {!r.slid && r.base != null ? `${r.base} →` : ''}
                  </Text>
                  <Text style={[styles.colPts, bigPts, { color: theme.inkSoft }]} numberOfLines={1}>
                    {r.slid ? 'Slid' : `+${r.primary}`}
                  </Text>
                  <Text style={[styles.colTotal, bigTotal, { color: theme.ink }]} numberOfLines={1}>{r.total}</Text>
                </>
              )}
            </View>
          ))}
        </View>

        <Text style={[styles.resultHint, bigHint, { color: theme.inkSoft }]}>Tap anywhere to close</Text>
        </View>
      </Pressable>
    </Modal>
  );
}

// Tap-the-SCORE standings, available any time.
function ScoresOverlay({ state, theme, onClose, shift = 0, shiftY = 0, maxH = 0, cardW = 0, fixed = false, tablet = false, uik = 1 }) {
  const standings = G.standings(state);
  // Fixed identical size on the short landscape screen; content-sized (capped) in
  // the tall orientations so a 4-row card doesn't balloon into empty space.
  const sizeStyle = maxH ? (fixed ? { height: maxH } : { maxHeight: maxH }) : null;
  const R = (v) => Math.round(v * uik);
  const bigTitle = tablet ? { fontSize: R(28) } : null;
  const bigSub = tablet ? { fontSize: R(22), marginBottom: R(18) } : null;
  const bigName = tablet ? { fontSize: R(22) } : null;
  const bigTotal = tablet ? { fontSize: R(22) } : null;
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.overlay, { backgroundColor: theme.overlay }]} onPress={onClose}>
        <Pressable style={[styles.resultCard, cardW ? { width: cardW, maxWidth: cardW } : null, sizeStyle, tablet && { padding: 22 }, { backgroundColor: theme.paper, borderColor: theme.line, transform: [{ translateX: shift }, { translateY: shiftY }] }]}>
          <Text style={[styles.resultTitle, bigTitle, { color: theme.ink }]}>Scores</Text>
          <Text style={[styles.resultSub, bigSub, { color: theme.inkSoft }]}>
            Through round {state.round} of 12 — low score wins
          </Text>
          <ScrollView style={fixed ? { flex: 1 } : { flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 2 }} showsVerticalScrollIndicator={false} alwaysBounceVertical={false}>
            {standings.map((s, i) => (
              <View key={i} style={[styles.resultRow, tablet && { paddingVertical: 14 }, { borderColor: theme.line }]}>
                <Text style={[styles.resultName, bigName, { color: theme.ink }]} numberOfLines={1}>
                  {i === 0 ? '★ ' : ''}{s.name}
                </Text>
                <Text style={[styles.resultTotal, bigTotal, { color: theme.ink }]}>{s.total}</Text>
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// The full 12-round schedule of wilds, deal sizes, and multipliers. Reachable
// any time by tapping the WILD chip. Finished rounds are dimmed; the current
// round is highlighted.
function RoundsOverlay({ state, theme, onClose, shift = 0, shiftY = 0, maxH = 0, cardW = 0, fixed = false, tablet = false, uik = 1 }) {
  const cur = state.round;
  // Fixed identical size on the short landscape screen; content-sized (capped) in
  // the tall orientations so the schedule shows without a forced-tall card.
  const sizeStyle = maxH ? (fixed ? { height: maxH } : { maxHeight: maxH }) : null;
  const R = (v) => Math.round(v * uik);
  const bigTitle = tablet ? { fontSize: R(28) } : null;
  const bigSub = tablet ? { fontSize: R(22), marginBottom: R(18) } : null;
  const bigIdx = tablet ? { fontSize: R(22), width: R(34) } : null;
  const bigChip = tablet ? { width: R(46), height: R(46), borderRadius: 11 } : null;
  const bigWild = tablet ? { fontSize: R(22) } : null;
  const bigDeal = tablet ? { fontSize: R(22) } : null;
  const bigMult = tablet ? { fontSize: R(22), width: R(48) } : null;
  const bigStatus = tablet ? { fontSize: R(22), width: R(58) } : null;
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.resultCard, cardW ? { width: cardW, maxWidth: cardW } : null, sizeStyle, tablet && { padding: 22 }, { backgroundColor: theme.paper, borderColor: theme.line, transform: [{ translateX: shift }, { translateY: shiftY }] }]}>
          <ScrollView style={fixed ? { flex: 1 } : { flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 4 }} showsVerticalScrollIndicator={false} alwaysBounceVertical={false}>
            <Text style={[styles.resultTitle, bigTitle, { color: theme.ink }]}>Rounds &amp; Wilds</Text>
            <Text style={[styles.resultSub, bigSub, { color: theme.inkSoft }]}>
              The wild rank changes every round · jokers are always wild
            </Text>
            {ROUNDS.map((rd) => {
              const done = rd.round < cur;
              const isCurrent = rd.round === cur;
              const fg = done ? theme.inkSoft : theme.ink;
              const chipColor = isCurrent ? theme.accent : (done ? theme.inkSoft : theme.ink);
              return (
                <View
                  key={rd.round}
                  style={[
                    styles.roundRow,
                    tablet && { paddingVertical: 11, gap: 14 },
                    isCurrent
                      ? { backgroundColor: alpha(ACCENT, 8), borderColor: theme.accent, borderWidth: 1.5 }
                      : { borderColor: theme.line, borderWidth: 1 },
                    done && { opacity: 0.5 },
                  ]}
                >
                  <Text style={[styles.roundIdx, bigIdx, { color: fg }]}>{rd.round}</Text>
                  <View style={[styles.roundWildChip, bigChip, { borderColor: chipColor }]}>
                    <Text style={[styles.roundWildText, bigWild, { color: chipColor }]}>{rd.wild}</Text>
                  </View>
                  <Text style={[styles.roundDeal, bigDeal, { color: fg }]}>{rd.deal} cards</Text>
                  <Text style={[styles.roundMult, bigMult, { color: rd.mult > 1 ? theme.accent : theme.inkSoft }]}>
                    {rd.mult > 1 ? `×${rd.mult}` : ''}
                  </Text>
                  <Text numberOfLines={1} style={[styles.roundStatus, bigStatus, { color: isCurrent ? theme.accent : theme.inkSoft }]}>
                    {done ? '✓' : isCurrent ? 'now' : ''}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// Soft guard against the classic live-play mistake: discarding on your post-
// slide final turn while you still hold a meld you could lay down, letting those
// cards count against you. We snap the card back and ask. "Lay down first" is
// the emphasized, recommended choice; "Discard anyway" honors intent.
function ConfirmDiscardOverlay({ theme, onLayDownFirst, onDiscardAnyway, shift = 0, shiftY = 0 }) {
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onLayDownFirst}>
      <Pressable style={[styles.overlay, { backgroundColor: theme.overlay }]} onPress={onLayDownFirst}>
        <Pressable style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line, transform: [{ translateX: shift }, { translateY: shiftY }] }]}>
          <Text style={[styles.resultTitle, { color: theme.ink }]}>Lay down first?</Text>
          <Text style={[styles.resultSub, { color: theme.inkSoft }]}>
            You still hold a meld you can lay down. If you discard now, those cards count against your score this round.
          </Text>
          <View style={styles.btnRow}>
            <Pressable onPress={onDiscardAnyway} style={[styles.resultBtnHalf, { borderWidth: 1, borderColor: theme.line }]}>
              <Text style={[styles.resultBtnText, { color: theme.ink }]}>Discard anyway</Text>
            </Pressable>
            <Pressable onPress={onLayDownFirst} style={[styles.resultBtnHalf, { backgroundColor: theme.ink }]}>
              <Text style={[styles.resultBtnText, { color: theme.paper }]}>Lay down first</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// Laid-down melds, drawn as small overlapped card groups. Used both in the
// thin strip above a non-slider's hand and, larger, filling the empty hand
// area once you've slid out.
// Order a laid-down meld so it reads naturally: a run low→high with any wilds
// filling the gaps (then extending the top), a set with the naturals together and
// the wilds after. The engine accepts any order, but a mixed order looks wrong.
function sortMeldForDisplay(meld, wildRank) {
  if (!wildRank) return meld;
  const naturals = meld.filter((c) => !isWild(c, wildRank));
  const wilds = meld.filter((c) => isWild(c, wildRank));
  if (meldType(meld, wildRank) !== 'run' || naturals.length === 0) {
    return [...naturals, ...wilds]; // set (or all-wild): naturals together, then wilds
  }
  // In a run the Ace can be LOW (A-2-3) or HIGH (Q-K-A). Value it high only when the
  // run sits at the top (has a K or Q and no 2). The Ace then leads the sequence
  // either way: A 2 3 ascending, or A K Q reading down from a high ace.
  const ranksIn = new Set(naturals.map((c) => c.rank));
  const aceHigh = ranksIn.has('A') && (ranksIn.has('K') || ranksIn.has('Q')) && !ranksIn.has('2');
  const val = (rank) => (rank === 'A' ? (aceHigh ? 14 : 1) : RANKS.indexOf(rank) + 1);
  const sorted = [...naturals].sort((a, b) => val(a.rank) - val(b.rank));
  const pool = [...wilds];
  const out = [];
  let expected = val(sorted[0].rank);
  for (const nat of sorted) {
    const v = val(nat.rank);
    while (expected < v && pool.length) { out.push(pool.shift()); expected++; } // wild fills a gap
    out.push(nat);
    expected = v + 1;
  }
  while (pool.length) out.push(pool.shift()); // any extra wilds extend the run
  if (aceHigh) out.reverse(); // high ace leads, reading down (A K Q …)
  return out;
}

function MeldGroups({ melds, theme, cardW = 28, onPickUp, wildRank }) {
  return melds.map((meld, gi) => {
    const shown = sortMeldForDisplay(meld, wildRank);
    const inner = (
      <View style={[styles.meldGroup, { borderColor: theme.line, backgroundColor: theme.card }]}>
        {shown.map((c, ci) => (
          <View key={c.id} style={{ marginLeft: ci === 0 ? 0 : -Math.round(cardW / 2) }}>
            <Card rank={c.rank} suit={c.suit} width={cardW} />
          </View>
        ))}
      </View>
    );
    if (!onPickUp) return <View key={gi}>{inner}</View>;
    // Gesture.Tap captures at the native level, so it fires even though the cards
    // are SVG (which swallow taps from the touchable responder system).
    const tap = Gesture.Tap().maxDistance(18).onEnd(() => { runOnJS(onPickUp)(gi); });
    return <GestureDetector key={gi} gesture={tap}>{inner}</GestureDetector>;
  });
}

// Bump this whenever I hand you a new TableScreen so we can confirm which build
// is actually live — it prints to the Metro log on mount. If the phone shows an
// older id than the file I sent, the new file didn't get applied.
const TABLE_BUILD = 'slide-2026-06-22h';

// Extra space below the hand and the bottom safe-area edge (portrait). Lower =
// hand sits closer to the bottom edge; raise it to lift the whole stack.
const FOOTER_BOTTOM_PAD = 0;
// Portrait vertical rhythm: the gap UNDER the opponents is weight 1, the gap
// BELOW the center cluster (above the hand) is weight PT_DROP. Higher = the
// cluster sits higher and the hand drops further toward the bottom.
const PT_DROP = 1.1;
// Gap between the stacked center elements (message box · stock/discard · action).
// Larger = message floats up toward the opponents and the action button drops
// down toward your hand (both move outward from the stock/discard together).
const PT_GAP = 22;
// Height of the message box so it matches the action button (like landscape).
// Mirror of the Slide button: slideBtn paddingVertical 14 * 2 + btnText lineHeight 26.
const PT_CTRL_H = 46;
// Width of the centered message box + action button, as a fraction of usable
// width. ~0.5 = half-again wider than the old flank columns, still not full-width.
const PT_CTRL_FRAC = 0.5;
// Portrait nudges (px): push the opponents down, lift the hand up. Kept small so the
// set-aside tray + hand both fit on screen in the high-deal late rounds.
const PT_OPP_DOWN = 6;
const PT_HAND_UP = 6;
// Portrait horizontal shift (px) applied to the HUD, opponents and center cluster
// (NOT the SLIDE logo, the hamburger dock, or the hand — the hand spans the full
// width and centers on its own), to re-center the play area against the reserved
// dock space on the right. Negative = left.
const PT_SHIFT_X = -10;

export default function TableScreen({ onReplayIntro }) {
  const { theme, mode, setMode, cardBack, setCardBack, playerNames, setPlayerNames, randomizeOrder, setRandomizeOrder } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height: winH } = useWindowDimensions();
  const isLandscape = width > winH;

  // Live hinge posture from expo-hinge (re-renders on change, so layout can switch on it).
  const hinge = useHinge();
  const hingeStr = hinge == null ? 'null' : (typeof hinge === 'object' ? JSON.stringify(hinge) : String(hinge));
  // Laptop/"folded" posture: the device is half-opened (top half standing as a display,
  // bottom half flat on the desk). The window geometry does NOT change when folded, so
  // we rely on the hinge status. Only meaningful in the upright (portrait) hold.
  // Hinge-TRACKED fold: the elements follow the live hinge angle, so moving the screen IS
  // the animation — they move as you fold, stop when you stop, reverse when you reverse.
  // foldAnim maps the angle: 0 at FOLD_OPEN_ANGLE (open), 1 at FOLD_CLOSED_ANGLE (folded).
  const FOLD_OPEN_ANGLE = 170;    // at/above this the board is open (portrait)
  const FOLD_CLOSED_ANGLE = 130;  // at/below this the fold is complete
  const hingeAngle = (hinge && typeof hinge.angle === 'number') ? hinge.angle
    : (hinge && hinge.status === 'partiallyOpen') ? 110
    : 180;
  const folded = !isLandscape && hingeAngle > 20 && hingeAngle < FOLD_OPEN_ANGLE;
  const foldTarget = Math.max(0, Math.min(1, (FOLD_OPEN_ANGLE - hingeAngle) / (FOLD_OPEN_ANGLE - FOLD_CLOSED_ANGLE)));
  // Tablet landscape = a large landscape screen with the status bar on top and NO
  // reserved side band (iPad); the Duo inner screen is excluded (it has an ~84pt side
  // inset). Defined early so useAside (and the board scaling) can gate on it.
  const innerOpenLandscape = isLandscape && Math.min(width, winH) >= 500;
  const tabletLandscape = innerOpenLandscape && insets.right <= 8;
  // iPad held upright: tablet-width portrait (not a folded Duo). Gates the portrait
  // tablet layout pass so none of it touches the iPhone portrait layout.
  const tabletPortrait = !isLandscape && !folded && Math.min(width, winH) >= 500 && insets.right <= 8;
  // This device's hinge sensor is effectively binary: it reports ~180° (open) or ~104°
  // (partially folded) with nothing in between, so there's no continuous angle to ride — the
  // instant you start folding, foldTarget snaps to 1. Rather than pop, we GLIDE foldAnim along
  // the measured straight line (open ↔ folded resting spots) over a comfortable eased duration,
  // so the piles/message/action visibly travel the path instead of jumping to the end.
  const FOLD_GLIDE_MS = 450;
  // Ease-OUT (not in-out): the sensor only trips once you're already partly folded, so the glide
  // must LEAVE the open start spot immediately and decelerate into the folded rest — an ease-in
  // would make the piles dwell at the (already out-of-sync) open spot before moving, which reads
  // as a wrong starting spot.
  const foldAnim = useSharedValue(0);
  useEffect(() => {
    foldAnim.value = withTiming(folded ? foldTarget : 0, { duration: FOLD_GLIDE_MS, easing: Easing.out(Easing.cubic) });
  }, [foldTarget, folded]);
  // Two-half split geometry + how far each mover travels between open and folded. Tunable.
  const FOLD_HINGE_FRAC = 0.5;
  const FOLD_HINGE_GAP = 20;
  const FOLD_OPP_DOWN = 50;  // push the opponent cards down into the roomier top half
  const FOLD_MSG_UP = 70;    // lift the status/message box up off the crease
  const foldTopRegionH = Math.round(winH * FOLD_HINGE_FRAC) - (insets.top + 2) - Math.round(FOLD_HINGE_GAP / 2);
  // Morph travel: folded elements rest at foldAnim=1; at foldAnim=0 they're pulled back to
  // their OPEN (portrait) spots, so they travel the full distance. Tune these so the open
  // end lands where portrait has them (then there's no pop where the layout switches).
  // PER-ELEMENT travel path. Each pair below is where that element sits when OPEN, given
  // as an (x,y) offset from its FOLDED resting spot. At foldAnim=1 the element is at its
  // folded spot (offset 0); at foldAnim=0 it's pulled by the offset to its portrait spot.
  // Dial each pair so the OPEN end lands exactly where portrait has it — then no pop.
  const FOLD_OPP_OX = 0,     FOLD_OPP_OY = -50;    // opponents: up a touch when open
  const FOLD_MSG_OX = 0,     FOLD_MSG_OY = -40;    // message: open end sits a touch ABOVE folded
  const FOLD_STOCK_OX = 124,  FOLD_STOCK_OY = -105; // stock: measured from screenshots @3x (portrait 802,1350px → folded 431,1666px) = (124,-105) — down-and-LEFT
  const FOLD_DISCARD_OX = -124, FOLD_DISCARD_OY = -105; // discard: mirror — down-and-RIGHT
  const FOLD_ACT_OX = 0,     FOLD_ACT_OY = 12;     // action: barely moves (it morphs shape, see below)
  const foldOppStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - foldAnim.value) * FOLD_OPP_OX }, { translateY: (1 - foldAnim.value) * FOLD_OPP_OY }] }));
  const foldMsgStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - foldAnim.value) * FOLD_MSG_OX }, { translateY: (1 - foldAnim.value) * FOLD_MSG_OY }] }));
  // Stock/discard travel: a STRAIGHT line between the measured portrait and folded resting spots
  // (one foldAnim drives X and Y together). With the offsets correct, foldAnim=0 sits exactly on
  // the portrait spot — no pop — and it glides straight to the folded spread.
  const foldStockStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - foldAnim.value) * FOLD_STOCK_OX }, { translateY: (1 - foldAnim.value) * FOLD_STOCK_OY }] }));
  const foldDiscardStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - foldAnim.value) * FOLD_DISCARD_OX }, { translateY: (1 - foldAnim.value) * FOLD_DISCARD_OY }] }));
  // Action-button shape MORPH. This hook (and the scalars it reads) MUST live above the
  // loading early-return below — a hook called after a conditional return changes the hook
  // count between renders and crashes React ("Rendered more hooks than during the previous
  // render"). Folded is always portrait, so the folded button size is based on the portrait
  // card cap (identical to the portrait slot size slotCardW uses below).
  // Phone portrait caps at 74; tablet portrait sizes the card for the round-12 worst case
  // (MAX_HAND_CARDS at the looser TAB_PT_PACKING) and holds THAT every round — so the hand,
  // opponent cards, piles and all the height reserves below scale up together on tablet.
  const PT_CARD_CAP = tabletPortrait
    ? Math.round(handCardSize(MAX_HAND_CARDS, width - 32, 999, TAB_PT_PACKING).cardW)
    : 74;                                                 // portrait card-width cap (matches handCardSize maxW)
  // Tablet-portrait fine-tuning (phone portrait and landscape are untouched). Taller
  // message box + action pill and larger helper text, since the bigger cards left the
  // center cluster looking sparse. Live-tuned, so these are plain knobs.
  const TP = {
    msgH: 66,        // message box height (vs PT_CTRL_H 46)
    msgFont: 16,     // message text (vs msgText 12)
    actPadV: 20,     // action pill vertical padding (vs slideBtn 14) — drives its height
    actFont: 18,     // action label (vs btnText 15)
    slotLabel: 14,   // STOCK / DISCARD labels (vs slotLabel 10)
    dropFont: 16,    // "Drop Here" / "Empty", stacked (vs emptyText 11)
    liftFont: 15,    // scratch "lift a card up here" hint (vs trayHint 11)
    seatGap: 56,     // gap between seat boxes (vs oppRow 26) — spreads Sawyer/Emerson out
  };
  const ptCtrlW = Math.round((width - 32) * PT_CTRL_FRAC); // portrait control / message width
  const FOLD_ACTION_W = Math.round(PT_CARD_CAP * 2.5);     // folded button WIDTH (wider than a pile)
  const FOLD_ACTION_H = Math.round(PT_CARD_CAP * 0.95);    // folded button HEIGHT (shorter — near square)
  const ACT_OPEN_H = 54;                                   // portrait pill height (slideBtn paddingVertical 14 + text)
  // Morph the size from the portrait pill (ptCtrlW × ACT_OPEN_H) to the folded button
  // (FOLD_ACTION_W × FOLD_ACTION_H) so it reshapes in place instead of popping or fading.
  const foldActStyle = useAnimatedStyle(() => ({
    width: ptCtrlW + (FOLD_ACTION_W - ptCtrlW) * foldAnim.value,
    height: ACT_OPEN_H + (FOLD_ACTION_H - ACT_OPEN_H) * foldAnim.value,
    transform: [{ translateX: (1 - foldAnim.value) * FOLD_ACT_OX }, { translateY: (1 - foldAnim.value) * FOLD_ACT_OY }],
  }));

  // TEMP fold debug: a heartbeat (proves the readout is re-rendering live) and a counter
  // of how many Dimensions "change" events fire. Fold the device and watch 'chg' — if it
  // ticks up, the app DOES see the fold (geometry trigger possible); if it stays 0 while
  // 'beat' keeps counting, the app sees nothing on fold and we need the native hinge API.
  const [foldBeat, setFoldBeat] = useState(0);
  const [foldChg, setFoldChg] = useState(0);
  const [foldLast, setFoldLast] = useState('—');
  useEffect(() => {
    if (!SHOW_FOLD_DEBUG) return;
    const iv = setInterval(() => setFoldBeat((b) => (b + 1) % 1000), 1000);
    const sub = Dimensions.addEventListener('change', ({ window, screen }) => {
      setFoldChg((c) => c + 1);
      setFoldLast(`w ${Math.round(window.width)}×${Math.round(window.height)} s ${Math.round(screen.width)}×${Math.round(screen.height)}`);
    });
    return () => { clearInterval(iv); if (sub && sub.remove) sub.remove(); };
  }, []);

  const game = useSlideGame(0);
  const { state } = game;

  // Resolve the display name for a given Settings slot (0 = human, 1-3 = AI),
  // falling back to the default when the field is blank.
  const nameForSlot = (slot) => {
    const src = (playerNames && playerNames.length === 4) ? playerNames : DEFAULT_PLAYER_NAMES;
    return (src[slot] || '').trim() || DEFAULT_PLAYER_NAMES[slot];
  };

  // Start a new game using the player names from Settings, shuffling the three AI seats when
  // "Randomize player order" is on. The human (slot 0) keeps its seat. Each seat records which
  // Settings slot it shows, so names stay editable live. Used by every "New Game" entry point.
  const startNewGame = () => {
    const aiSlots = [1, 2, 3];
    if (randomizeOrder) {
      for (let i = aiSlots.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [aiSlots[i], aiSlots[j]] = [aiSlots[j], aiSlots[i]];
      }
    }
    const slots = [0, ...aiSlots];
    game.newGame({ names: slots.map(nameForSlot), options: { dealerMode: 'rotate', slots } });
  };

  // Live names: whenever a name is edited in Settings, re-label the seated
  // players right away (respecting the slot each seat was dealt) instead of
  // waiting for the next new game.
  useEffect(() => {
    if (!state || !Array.isArray(state.players)) return;
    const names = state.players.map((p, i) => nameForSlot(p.slot != null ? p.slot : i));
    if (names.some((nm, i) => nm !== state.players[i].name)) game.setNames(names);
  }, [playerNames, state]);


  const [menuOpen, setMenuOpen] = useState(false);
  const [menuView, setMenuView] = useState('menu'); // landscape panel sub-view: 'menu' | 'settings'
  // Each time the menu opens, start at the top-level menu.
  useEffect(() => { if (menuOpen) setMenuView('menu'); }, [menuOpen]);
  const [showScores, setShowScores] = useState(false);
  const [showRounds, setShowRounds] = useState(false);
  const [chipSize, setChipSize] = useState(null); // measured WILD box, copied to SCORE
  const [selected, setSelected] = useState([]);   // card ids selected for laying down
  const [pendingDiscard, setPendingDiscard] = useState(null); // card id awaiting a "discard anyway?" confirm
  const [asideGroups, setAsideGroups] = useState([]); // tray stacks: [{ ids: cardId[], x: window-x drop anchor }] (cards are still in your hand)

  const toggleSelect = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // Clear any selection whenever laying down isn't currently allowed.
  useEffect(() => { if (!game.canLayDown) setSelected([]); }, [game.canLayDown]);

  // One quiet line per app start, so it's easy to confirm a reload took the
  // latest file. Not per-render.
  useEffect(() => { console.log('[SLIDE]', TABLE_BUILD); }, []);

  // The round-end / game-over results modal. Opens automatically when a round
  // ends; the user taps it away. Navigation (Next round / New game) lives in the
  // footer, so dismissing the modal just reveals the table underneath.
  const [resultOpen, setResultOpen] = useState(false);
  const phase = state ? state.phase : null;
  const roundNo = state ? state.round : null;
  // Auto-open the end-of-hand popup ONLY when the game TRANSITIONS into a completed
  // phase — not on every mount. On a JS reload the component remounts with the game
  // state restored from storage (often already in 'scoring'), and the old code
  // re-opened the popup every time because it just checked "is the phase complete?".
  // Tracking the previous phase/round in a ref — seeded on the first run so a reload
  // counts as "already seen" — means a reload leaves the screen as-is.
  const prevPhaseKey = useRef(null);
  useEffect(() => {
    const key = `${phase}:${roundNo}`;
    const isComplete = phase === 'scoring' || phase === 'gameOver';
    if (isComplete) {
      // Open only on a real transition (prev key existed and differs), so the first
      // run after a mount/reload never reopens a popup the player already dismissed.
      if (prevPhaseKey.current !== null && prevPhaseKey.current !== key) setResultOpen(true);
    } else {
      setResultOpen(false);
    }
    prevPhaseKey.current = key;
  }, [phase, roundNo]);

  const onWildLayout = (e) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setChipSize((p) => (p && p.width === w && p.height === h ? p : { width: w, height: h }));
  };

  const dropActive = useSharedValue(0);
  // Window rect of the discard pile, so the hand can light up / discard based on where the
  // dragged CARD is (its top edge reaches the pile) rather than how far the finger has lifted —
  // the card is held below the finger, so it touches the pile well before the finger gets there.
  const discardRect = useSharedValue(null);
  const discardMeasureRef = useRef(null);
  const measureDiscard = () => {
    if (discardMeasureRef.current && discardMeasureRef.current.measureInWindow) {
      discardMeasureRef.current.measureInWindow((x, y, w, h) => {
        if (w > 0 && h > 0) discardRect.value = { x, y, w, h };
      });
    }
  };
  // Window rect of the whole scratch-tray band (both rows), measured off the OUTER dashed box so
  // it exists even when the tray is empty. The hand's drag gesture uses it so a drop ANYWHERE in
  // the band — including the lower row, which sits too close to the hand to clear the lift
  // threshold — sets the card aside; trayBandTop is the row-split reference for rowFromY. Only
  // populated for the two-row tablet-portrait tray; null elsewhere so phone/landscape keep the
  // lift-distance path.
  const trayRect = useSharedValue(null);
  const trayBandRef = useRef(null);
  const trayBandTop = useRef(0);
  const discardSlotStyle = useAnimatedStyle(() => ({
    borderColor: dropActive.value ? theme.accent : theme.line,
    transform: [{ scale: withTiming(dropActive.value ? 1.05 : 1, { duration: 120 }) }],
    backgroundColor: dropActive.value ? DISCARD_GLOW : theme.card,
  }));

  // While a hand card is being dragged, lift the whole hand layer above the
  // table row so the dragged card paints IN FRONT of the discard slot (a child's
  // zIndex can't escape its parent's stacking, so this has to happen at handWrap).
  // At rest it sits at 3 — just above the message bubble (2) — so cards that
  // "stand up" when selected for a lay-down also render in front of the message.
  const dragActive = useSharedValue(0);
  const handZStyle = useAnimatedStyle(() => ({ zIndex: dragActive.value ? 30 : 3 }));

  // Set-aside tray highlight (portrait): lights up while a card is lifted into its
  // band so you can see it'll be set aside, not discarded.
  const trayActive = useSharedValue(0);
  // Window-x ranges of each tray stack, so the hand gesture can tell which stack a
  // lifted card is over. hoverGroup is that stack's index while hovering (-1 = empty
  // space → new stack, -2 = not over the tray at all).
  const asideRanges = useSharedValue([]);
  const hoverGroup = useSharedValue(-2);
  const hoverIndex = useSharedValue(0); // insertion slot within the hovered stack, for the live gap
  // A scratch card being dragged inside the tray (so it feels like the hand): id of
  // the card, its live offset, and whether it's down in the "return to hand" zone.
  // outId: the card just released to a different stack / the hand. It's hidden until the
  // re-parent commits, so it doesn't flash at its old slot during the hand-off.
  const trayDrag = { id: useSharedValue(''), startX: useSharedValue(0), tx: useSharedValue(0), ty: useSharedValue(0), ret: useSharedValue(0), outId: useSharedValue('') };
  const groupLayouts = useRef([]);   // per-stack {x,w,y,h} relative to the tray row (y/h for 2-row trays)
  const trayRowRef = useRef(null);
  const trayWinLeft = useRef(0);
  const trayWinWidth = useRef(0);
  const trayWinTop = useRef(0);       // tray window-Y, so a drop's row can be derived from its Y
  const [, forceTrayTick] = useState(0); // bump to re-render free-placed stacks when the tray geometry is (re)measured
  const recomputeRanges = () => {
    const ranges = [];
    groupLayouts.current.forEach((L, gi) => {
      if (L && gi < asideGroups.length) ranges.push({
        l: trayWinLeft.current + L.x, r: trayWinLeft.current + L.x + L.w,
        t: trayWinTop.current + (L.y || 0), b: trayWinTop.current + (L.y || 0) + (L.h || 0), gi,
      });
    });
    asideRanges.value = ranges;
  };
  const onGroupLayout = (gi, x, w, y, h) => { groupLayouts.current[gi] = { x, w, y, h }; recomputeRanges(); };
  const measureTrayRow = () => {
    if (trayRowRef.current && trayRowRef.current.measureInWindow) {
      trayRowRef.current.measureInWindow((x, y, w) => {
        const changed = trayWinLeft.current !== x || trayWinWidth.current !== w || trayWinTop.current !== y;
        trayWinLeft.current = x; trayWinWidth.current = w; trayWinTop.current = y;
        recomputeRanges();
        if (changed) forceTrayTick((t) => t + 1);
      });
    }
  };
  // Measure the outer tray band (always present, empty or filled) → the band rect for the hand's
  // drag gesture and the row-split reference. Only the two-row tablet tray uses it.
  const measureTrayBand = () => {
    if (trayBandRef.current && trayBandRef.current.measureInWindow) {
      trayBandRef.current.measureInWindow((x, y, w, h) => {
        trayBandTop.current = y;
        trayRect.value = (tabletPortrait && h > 0) ? { top: y, bottom: y + h } : null;
      });
    }
  };
  const TRAY_LINE = theme.line;
  const TRAY_HOT_LINE = theme.ok || theme.accent;
  const TRAY_HOT_BG = alpha(theme.ok || theme.accent, 10);
  const trayStyle = useAnimatedStyle(() => ({
    borderColor: trayActive.value ? TRAY_HOT_LINE : TRAY_LINE,
    backgroundColor: trayActive.value ? TRAY_HOT_BG : 'transparent',
    // Lift the whole tray above the hand while a scratch card is being dragged, so a
    // card dragged down toward the hand rides over it instead of under it.
    zIndex: trayDrag.id.value !== '' ? 40 : 2,
  }));

  // Prune set-aside ids that have left the hand (discarded, laid down, new round),
  // dropping any stack that empties out.
  useEffect(() => {
    const ids = (state && state.players && state.players[0] && state.players[0].hand)
      ? state.players[0].hand.map((c) => c.id) : [];
    setAsideGroups((prev) => {
      let changed = false;
      const next = prev
        .map((g) => { const ng = g.ids.filter((id) => ids.indexOf(id) >= 0); if (ng.length !== g.ids.length) changed = true; return { x: g.x, row: g.row || 0, ids: ng }; })
        .filter((g) => g.ids.length > 0);
      if (next.length !== prev.length) changed = true;
      return changed ? next : prev;
    });
  }, [state]);

  // A fresh deal gets a clean tray. Card ids are stable across the whole deck, so a card
  // you set aside last round can be dealt back to you this round — and the prune above
  // would KEEP it (it's in your hand), leaving a lone card sitting in the tray you never
  // placed. Clearing on the round change starts every round with an empty scratch area.
  useEffect(() => { setAsideGroups([]); }, [roundNo]);
  // Once a re-parent (move / new / return) has committed, reveal the card in its new home.
  useEffect(() => { trayDrag.outId.value = ''; }, [asideGroups]);

  // Loading / not-ready: simple branded splash.
  if (game.loading || !state) {
    return (
      <View style={[styles.root, styles.loading, { backgroundColor: theme.paper }]}>
        <Text style={[styles.wordmark, { color: theme.ink, fontSize: 40 }]}>
          SL<Text style={{ color: theme.accent }}>I</Text>DE
        </Text>
      </View>
    );
  }

  // --- Derive the view from live engine state ---
  const me = state.players[0];
  const round = G.getRoundInfo(state);
  const hand = me.hand;
  const myDiscardTop = me.discardPile.length ? me.discardPile[me.discardPile.length - 1] : null;

  // Set-aside tray (portrait, normal play only — not while laying down post-slide).
  // Cards you set aside stay part of your hand for the engine; this only splits them
  // out of the draggable strip into a tray above it, so your working hand is cleaner.
  // Tablet keeps the scratch tray available even after you lay melds down (as long as you
  // still hold cards), so your arrangement isn't yanked back into your hand mid-turn — the
  // laid melds show in the hand row there, leaving the tray band free. Portrait/Duo keep the
  // original behavior (tray retires once melds are laid, since it shares the laid-meld shelf).
  const laidDown = !!(me.meldsLaidDown && me.meldsLaidDown.length > 0);
  const useAside = tabletLandscape
    ? hand.length > 0
    : (!isLandscape && !laidDown);
  const cardById = {};
  hand.forEach((c) => { cardById[c.id] = c; });
  const asideSet = {};
  if (useAside) asideGroups.forEach((g) => g.ids.forEach((id) => { asideSet[id] = true; }));
  const handAside = useAside ? hand.filter((c) => asideSet[c.id]) : [];
  const handMain = useAside ? hand.filter((c) => !asideSet[c.id]) : hand;
  // Where in stack `gi` a card dropped at window-x `dropX` should land, so cards can
  // be ordered within a stack (overlapped by trayStep, left edge from its layout).
  const insertIndexForGroup = (gi, dropX, groupLen) => {
    const L = groupLayouts.current[gi];
    if (!L || dropX == null) return groupLen;
    let idx = Math.round((dropX - (trayWinLeft.current + L.x)) / trayStep);
    if (idx < 0) idx = 0;
    if (idx > groupLen) idx = groupLen;
    return idx;
  };
  // A new free-placed stack stores the raw window-x drop point; render (trayClampLeft) turns
  // it into a tray-local left, so the stack sits roughly where you released it.
  const newAnchorX = (dropX) => (dropX == null ? trayWinLeft.current + trayWinWidth.current / 2 : dropX);
  // Drop a lifted card onto stack `gi` at the drop position (join / order within it),
  // or into empty space (gi < 0 → a NEW free-placed stack anchored at the drop point).
  const setAsideOne = (id, gi, dropX, dropY) => setAsideGroups((prev) => {
    const cleaned = prev.map((g) => ({ x: g.x, row: g.row || 0, ids: g.ids.filter((x) => x !== id) })); // id shouldn't be here, but stay safe
    if (gi != null && gi >= 0 && gi < cleaned.length) {
      const idx = insertIndexForGroup(gi, dropX, cleaned[gi].ids.length);
      return cleaned.map((g, i) => { if (i !== gi) return g; const c = g.ids.slice(); c.splice(idx, 0, id); return { x: g.x, row: g.row, ids: c }; }).filter((g) => g.ids.length > 0);
    }
    return cleaned.filter((g) => g.ids.length > 0).concat([{ x: newAnchorX(dropX), row: rowFromY(dropY), ids: [id] }]);
  });
  const returnOne = (id) => setAsideGroups((prev) => prev.map((g) => ({ x: g.x, row: g.row || 0, ids: g.ids.filter((x) => x !== id) })).filter((g) => g.ids.length > 0));
  // Live reorder of a card within its own stack (called repeatedly as you drag sideways).
  const onReorderWithin = (id, toIdx) => setAsideGroups((prev) => {
    const groups = prev.map((g) => ({ x: g.x, row: g.row || 0, ids: g.ids.slice() }));
    const gi = groups.findIndex((g) => g.ids.indexOf(id) >= 0);
    if (gi < 0) return prev;
    const ids = groups[gi].ids;
    const from = ids.indexOf(id);
    let to = toIdx;
    if (to < 0) to = 0;
    if (to > ids.length - 1) to = ids.length - 1;
    if (from === to) return prev;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    return groups;
  });
  // A scratch card was dragged: 'return' to hand, 'move' onto stack `target` at slot
  // `insertAt` (join another stack, or reorder within its own), or 'new' free-placed stack.
  const onTrayAction = (id, action, target, insertAt, dropX, dropY) => {
    if (action === 'return') { returnOne(id); return; }
    setAsideGroups((prev) => {
      const groups = prev.map((g) => ({ x: g.x, row: g.row || 0, ids: g.ids.slice() }));
      const fromGi = groups.findIndex((g) => g.ids.indexOf(id) >= 0);
      if (fromGi < 0) return prev;
      groups[fromGi] = { x: groups[fromGi].x, row: groups[fromGi].row, ids: groups[fromGi].ids.filter((x) => x !== id) };
      if (action === 'move' && target >= 0 && target < groups.length) {
        let idx = insertAt == null ? groups[target].ids.length : insertAt;
        if (idx < 0) idx = 0;
        if (idx > groups[target].ids.length) idx = groups[target].ids.length;
        groups[target].ids.splice(idx, 0, id);
      } else {
        groups.push({ x: newAnchorX(dropX), row: rowFromY(dropY), ids: [id] }); // 'new' free-placed at the drop point + row
      }
      return groups.filter((g) => g.ids.length > 0);
    });
  };

  const opponents = state.players.slice(1).map((p, k) => ({
    id: 'p' + (k + 1),
    seat: k + 1, // engine player index
    name: p.name,
    handCount: p.hand.length,
    discard: p.discardPile.length ? p.discardPile[p.discardPile.length - 1] : null,
    slid: p.hasSlid,
  }));

  const topOpps = opponents.slice(0, 3);
  const [oppLeft, oppMid, oppRight] = topOpps; // table seats: left, far (center), right

  const myTurn = game.isMyTurn;
  const awaitingDraw = myTurn && state.turnPhase === 'awaitingDraw';
  const awaitingDiscard = myTurn && state.turnPhase === 'awaitingDiscard';
  const iAmDealer = state.dealerIndex === 0;
  // Stock can run dry during the post-slide final turns; players then draw from a
  // discard pile instead, so the stock pile is disabled and the prompt changes.
  const stockEmpty = state.stock.length === 0;

  const available = width - 32;
  // Size the hand for the round's full draw (deal + 1) and hold that size all
  // round, so cards never resize as you discard or lay down. HAND_RESERVE fixes
  // the hand area's height, so it stays put when the hand empties on a slide.
  const sz = handCardSize(
    Math.max(round.deal + 1, hand.length),
    available,
    isLandscape ? 52 : PT_CARD_CAP,
    tabletPortrait ? TAB_PT_PACKING : 0.62,
  );
  // Reserves are based on the card-size CAP, not this round's actual card size, so the
  // opponent row, scratch shelf and hand area keep a constant height every round. The
  // deal grows each round (smaller cards), but these heights no longer change — so the
  // center cluster (message / stock+discard / action) never shifts between rounds.
  // PT_CARD_CAP is hoisted above the loading early-return (see the morph hook).
  const HAND_RESERVE = Math.round((isLandscape ? 52 : PT_CARD_CAP) * CARD_ASPECT);
  // +25 reserves room for the laid-meld backdrop (meldGroup paddingV+border, ~10px) on
  // top of the shelf's own padding/border, so laying down a meld FILLS the shelf's
  // existing height instead of growing it — otherwise the shelf expands on lay-down and
  // snaps back on the next round, shifting the whole board.
  const TRAY_RESERVE = Math.round(Math.round(PT_CARD_CAP * 0.92) * CARD_ASPECT) + 25;
  const OPP_ROW_RESERVE = Math.round(28 + PT_CARD_CAP * 0.26 * 1.3 + PT_CARD_CAP * CARD_ASPECT) + 6;
  // Scratch-tray card size + overlap step (one place, shared by layout, hit-testing
  // and the live-gap math).
  // Scratch tray sizing: the tray can never grow past the board width — instead the
  // cards scale DOWN as you set more aside, so a wide tray still fits and nothing gets
  // pushed off either edge. Start from the normal size and shrink only if needed.
  const baseTrayW = Math.round(sz.cardW * 0.92);
  let trayCardW = baseTrayW;
  if (useAside && asideGroups.length) {
    const groupLens = asideGroups.map((g) => g.ids.filter((id) => cardById[id]).length).filter((n) => n > 0);
    const G = groupLens.length;
    const totalSlots = groupLens.reduce((s, n) => s + 1 + (n - 1) * 0.52, 0); // half-overlap slots
    if (G > 0 && totalSlots > 0) {
      const trayAvail = available - 32;               // tray margins (6) + padding (8) each side + safety
      const fixed = G * 4 + Math.max(0, G - 1) * 14;   // per-group border + inter-group gap
      const fitW = Math.floor((trayAvail - fixed) / totalSlots);
      trayCardW = Math.max(26, Math.min(baseTrayW, fitW));
    }
  }
  let trayStep = Math.max(12, Math.round(trayCardW * 0.52));

  // ptCtrlW (portrait centered message/action width) is hoisted above the early-return.

  // Status message — one concise line, shared by both orientations (both show it
  // in a narrow box beside the stock/discard, so the verbose variant is gone).
  let shortMessage;
  if (state.phase === 'scoring') shortMessage = `Round ${round.round} complete`;
  else if (state.phase === 'gameOver') shortMessage = 'Game over';
  else if (!myTurn) {
    const cur = state.players[state.currentPlayer];
    shortMessage = game.aiThinking.active ? `${cur.name} is thinking…` : `${cur.name}'s turn`;
  } else if (awaitingDraw) shortMessage = stockEmpty ? 'Stock empty — draw from a discard.' : 'Your turn — draw a card.';
  else if (game.canSlide) shortMessage = 'Discard, or Slide to go out.';
  else if (game.canLayDown && game.hasLayableMeld) shortMessage = 'Lay down a meld, then discard.';
  else if (game.canLayDown) shortMessage = 'Final turn — discard.';
  else shortMessage = 'Drag a card up to discard.';

  // The action button is the player's "go out" control. It always reads
  // "Slide — Go Out!", greyed and disabled until you can actually slide, and
  // swaps to Next Round at round end. The contextual prompts (draw / discard /
  // whose turn) live in the message bubble, so the button no longer echoes them.
  const idleLabel = 'Slide';

  // A valid lay-down: 3+ selected cards forming a meld, leaving a card to discard.
  const layValid =
    game.canLayDown &&
    selected.length >= 3 &&
    game.checkMeld(selected) &&
    hand.length - selected.length >= 1;

  const isOpponentTurn = (seat) => state.phase === 'playing' && state.currentPlayer === seat;

  // ---- Landscape proportional frame: the designed % layout (LS) maps into the
  //      safe-area content box, and every piece sizes off its own box so the
  //      board fills the screen and adapts to any device (Duo, simulators, tent). ----
  const lsPadL = Math.max(16, insets.left);
  const lsPadR = Math.max(16, insets.right);
  const frameW = Math.max(1, width - lsPadL - lsPadR);
  // The content frame sits in the SAFE area (between the insets), which the island
  // pushes left of the raw screen centre — that's where the board visually belongs.
  // The score/history/etc. overlays are native modals that centre on the raw screen,
  // so we translate their cards by this to land them on the BOARD's centre instead.
  const lsCenterShift = isLandscape ? (lsPadL - lsPadR) / 2 : 0;
  // Folded: the score/result/etc. overlays are full-screen Modals that center on the raw
  // screen — which lands them on the crease. Shift them up so they center in the TOP half
  // (FOLD_OVERLAY_FRAC of window height). Tunable; 0.25 = middle of the top half.
  const FOLD_OVERLAY_FRAC = 0.25;
  const foldOverlayShiftY = folded ? Math.round((FOLD_OVERLAY_FRAC - 0.5) * winH) + 20 : 0; // +20: clear the system clock/wifi
  // Folded: the long History list must fit the top half — fill its width and cap its
  // height so it stays on-screen (the list scrolls inside).
  const foldOverlayMaxW = folded ? Math.round(width - 40) : 0;
  const foldOverlayMaxH = folded ? Math.round(winH * FOLD_HINGE_FRAC) - 44 : 0;
  const frameH = Math.max(1, winH - (insets.top + 2) - (isLandscape ? insets.bottom : 0));
  // Cap HUD popups (Scores / Rounds / Stats) to the frame so a long list scrolls
  // inside the card instead of the card overflowing the screen.
  // (innerOpenLandscape / tabletLandscape are defined up near the fold detection so
  // useAside and the board scaling can gate on them.)
  // Device-adjusted landscape map: on a tablet the raw LS message box + "Slide" action
  // button read oversized, so shrink those. Everything else inherits the shared LS
  // fractions (Duo landscape unchanged). The opponent SEATS are positioned/sized
  // explicitly for tablet below (see tabletSeat), so they are NOT overridden here.
  // Tablet: scale the whole HUD top line (logo, WILD/SCORE buttons, Round) down a touch
  // more than the board, since the HUD boxes are frame-proportional and didn't carry the
  // board reduction. tScaleBox shrinks each HUD box's backdrop (width AND height, centered)
  // and the fonts + hamburger pick up tHudK below, so the whole top line scales as a unit.
  const tHudK = tabletLandscape ? 0.80 : 1;
  const tScaleBox = (b) => ({ ...b, x: b.x + (b.w / 2) * (1 - tHudK), y: b.y + (b.h / 2) * (1 - tHudK), w: b.w * tHudK, h: b.h * tHudK });
  // Slim a HUD box by `px`, keeping its center (Wild/Score buttons trimmed per request).
  const narrowPx = (b, px) => ({ ...b, x: b.x + (px / 2) / frameW, w: b.w - px / frameW });
  // HUD width knobs: each of Wild/Score is trimmed T_HUD_BTN_NARROW_PX, then the two are
  // pulled toward Round (frame center) so the whole HUD card is T_HUD_NARROW_PX narrower.
  // The logo and hamburger stay put.
  const T_HUD_BTN_NARROW_PX = 10;
  const T_HUD_NARROW_PX = 100; // total Wild↔Score span pulled in (~50px per button toward center)
  let tWildBox = tabletLandscape ? narrowPx(tScaleBox(LS.wild), T_HUD_BTN_NARROW_PX) : LS.wild;
  let tScoreBox = tabletLandscape ? narrowPx(tScaleBox(LS.score), T_HUD_BTN_NARROW_PX) : LS.score;
  if (tabletLandscape) {
    const wC = tWildBox.x + tWildBox.w / 2, sC = tScoreBox.x + tScoreBox.w / 2;
    const sx = (sC - wC) > 0 ? 1 - (T_HUD_NARROW_PX / frameW) / (sC - wC) : 1;
    const narrowX = (b) => { const c = b.x + b.w / 2; return { ...b, x: (0.5 + (c - 0.5) * sx) - b.w / 2 }; };
    tWildBox = narrowX(tWildBox); tScoreBox = narrowX(tScoreBox);
  }
  const LSd = tabletLandscape
    ? {
        ...LS,
        logo:  tScaleBox(LS.logo),
        wild:  tWildBox,
        round: tScaleBox(LS.round),
        score: tScoreBox,
        // Action mirrors the message box on the right (both ~0.238 wide). Board pulled UP
        // (y~0.44) so the scratch tray + hand fit the lower third.
        table:   { ...LS.table,   y: 0.386, h: 0.19 },
        message: { ...LS.message, x: 0.0712, y: 0.436, w: 0.238, h: 0.09 },
        action:  { ...LS.action,  x: 0.6908, y: 0.436, w: 0.238, h: 0.08 },
        hand:    { ...LS.hand,    y: 0.80 + 10 / frameH, h: 0.20 },
      }
    : LS;

  // HUD popups (Scores / Rounds / Stats): a FIXED identical size on the short
  // landscape screen AND in the folded "laptop" top half (so Scores and Rounds
  // match); content-sized (capped) only in tall fully-open portrait. On the big
  // inner landscape screen, cap the size so they read as modals, not full panels.
  const overlayFixed = isLandscape || folded;
  const overlayCardW = isLandscape
    ? (innerOpenLandscape ? Math.min(520, Math.round(frameW * 0.6)) : Math.round(frameW * (1 - 2 * LS_PANEL_MH)))
    : (folded ? Math.round(width * 0.88) : undefined);
  const overlayMaxH = isLandscape
    ? (innerOpenLandscape ? Math.min(600, Math.round(frameH * 0.80)) : Math.round(frameH * (1 - 2 * LS_PANEL_MV)))
    : (folded ? Math.max(200, Math.round(foldOverlayMaxH * 0.82)) : Math.round(frameH * (1 - 2 * LS_PANEL_MV)));
  const lsBox = (k) => {
    const f = LSd[k];
    return { position: 'absolute', left: frameW * f.x, top: frameH * f.y, width: frameW * f.w, height: frameH * f.h, ...(LS_DEBUG ? { borderWidth: 1, borderColor: 'rgba(0,120,255,0.45)' } : null) };
  };
  // ---- One shared card size for the whole landscape board ----
  // The hand sizes its cards for the biggest hand any round can produce
  // (MAX_HAND_CARDS) in the full widened hand box, and holds that size all round.
  // Every other card on the board — the opponents' discards and the stock/discard
  // slots — now uses this SAME size (lsCardW), so the screen reads as one
  // consistent set. The seat boxes (LS map) grow vertically to hold the full card.
  const lsAvail = frameW * LS.hand.w * 0.98;
  // Tablet: scale the whole board's cards down (T_BOARD_SCALE) so a scratch tray fits
  // above the hand like portrait. One factor drives every board card — opponents, stock,
  // discard, hand and the tray — keeping proportions; the vertical reflow below (LSd y
  // overrides + tabletSeat) opens the band for the tray. One knob to tune the scale.
  // tBoardFit scales the whole tablet board down on smaller iPads so it fits their shorter
  // frames: 1.0 on the Pro 13" (frameH 978) and ~0.85 on the mini (frameH ~698) — a ~15%
  // reduction there — with the Air in between. One frame-relative factor applied to the card
  // scale AND the landscape fonts so everything shrinks together. The 0.525 sets how hard
  // smaller screens shrink (0.7 → ~20% on the mini, 0.525 → ~15%). Pro's v2 tuning stays 1.0.
  const tBoardFit = tabletLandscape ? Math.min(1, 1 - 0.525 * (1 - frameH / 978)) : 1;
  const T_BOARD_SCALE = tabletLandscape ? 0.80 * tBoardFit : 1;
  const lsFixedCardW = Math.round(handCardSize(MAX_HAND_CARDS, lsAvail, (frameH * LS.hand.h) / CARD_ASPECT).cardW * T_BOARD_SCALE);
  const lsCardW = lsFixedCardW;                 // unified board card width
  // Tablet landscape: the scratch tray is built from portrait sizing (small cap); match
  // its cards to the board's card size instead.
  if (tabletLandscape) {
    trayCardW = lsCardW; // tray cards match the hand card graphics
    trayStep = Math.max(12, Math.round(trayCardW * 0.52));
  }
  if (tabletPortrait) {
    trayCardW = baseTrayW; // full-size tray cards — the two rows give the room
    trayStep = Math.max(12, Math.round(trayCardW * 0.52));
  }
  // Two-row scratch tray (tablet portrait): stacks carry a row (0=top, 1=bottom) picked by
  // where you release them vertically; trayRowStep is one row's height (card + gap), and
  // rowFromY maps a window-Y drop to its row. Everything else stays single-row (trayRows 1).
  const trayRows = tabletPortrait ? 2 : 1;
  const TRAY_ROW_GAP = 8;
  const trayRowStep = Math.round(trayCardW * CARD_ASPECT) + TRAY_ROW_GAP;
  const rowFromY = (dropY) => (trayRows > 1 && dropY != null && (dropY - trayBandTop.current) >= trayRowStep) ? 1 : 0;
  const lsCount = Math.max(1, hand.length);
  const lsFlat = lsFixedCardW * lsCount;
  // Cards always FAN at a constant overlap (LS_FAN), so a hand looks the same whether you hold 9 or
  // 10. Only when the hand is so large it won't fit even fanned do we tuck tighter to make it fit.
  // The old code keyed off the FLAT (edge-to-edge) width: a hand that didn't fit flat but DID fit
  // fanned got spread to "just barely overlapping" instead of fanned — that's why 10 cards went
  // side-by-side while 9 stayed fanned. Keying off the fanned width keeps the fan consistent.
  const LS_FAN = 18;
  const lsRowFanned = lsFlat - (lsCount - 1) * LS_FAN;
  const lsOverlap = lsRowFanned > lsAvail
    ? Math.min(lsFixedCardW * 0.55, (lsFlat - lsAvail) / Math.max(1, lsCount - 1))
    : LS_FAN;
  const szLs = { cardW: lsFixedCardW, overlap: lsOverlap };
  // Opponent name tied to the card; the seat boxes hold the full-size card + name.
  const lsOppNameSize = Math.max(11, Math.round(lsCardW * 0.26));
  // Tablet opponent seats: a backdrop that FRAMES the unified-size card (lsCardW — the
  // same size as the hand/stock/discard cards) plus its name, laid out evenly across the
  // width so the middle seat (Parker) centers on the board axis (frameW/2), aligning with
  // the Round label and the stock/discard cluster. T_SEAT_MARGIN is the backdrop width
  // beyond the card (half on each side) — the one knob to widen/narrow the backdrops.
  // tUIK scales the fixed-pixel tablet values (dialed on the iPad Pro 13", frameH 978) by
  // the current frame height, so they shrink proportionally on smaller iPads (~0.71 on the
  // mini, ~0.78 on the Air) and stay 1.0 on the Pro. The fraction-based layout and the
  // frameH-derived fonts already scale on their own; this is only for the hardcoded px.
  const tUIK = tabletLandscape ? frameH / 978 : 1;
  // Tablet HUD backing card: a tight, concentric offset of the Wild/Score buttons — the
  // same rounded-rectangle shape, inflated by T_HUD_PAD px evenly on every side, with a
  // corner radius of (button radius + pad) so the card's corners parallel the buttons'.
  // The two knobs: T_HUD_PAD = even gap between button edge and card; T_HUD_BTN_RADIUS
  // matches lsBtnBox/lsWild borderRadius. The Duo keeps its original fixed card (see render).
  const T_HUD_PAD = 3;
  const T_HUD_BTN_RADIUS = 10;
  const hudBdLeft = frameW * LSd.wild.x - T_HUD_PAD;
  const hudBdTop = frameH * LSd.wild.y - T_HUD_PAD;
  const hudBdW = frameW * (LSd.score.x + LSd.score.w - LSd.wild.x) + 2 * T_HUD_PAD;
  const hudBdH = frameH * LSd.wild.h + 2 * T_HUD_PAD;
  const hudBdRadius = T_HUD_BTN_RADIUS + T_HUD_PAD;
  const T_SEAT_MARGIN = Math.round(89 * tUIK);
  const tSeatW = Math.round(lsCardW + T_SEAT_MARGIN);
  // Extra seat height. The name band stays flush to the box top (space-between), so this
  // lands in the card region below it — more room around the playing-card graphic, which
  // the seats center in that region (centerBody).
  const T_SEAT_CARD_PAD = 10;
  const tSeatH = Math.round(lsCardW * CARD_ASPECT + lsOppNameSize + Math.round(36 * tUIK)) + T_SEAT_CARD_PAD;
  const tTrayH = Math.round(lsCardW * CARD_ASPECT) + Math.round(28 * tUIK);

  // ---- Even vertical rhythm (tablet) ----
  // The three mid bands — the opponent seat row, the center cluster (stock/discard with the
  // message + action boxes), and the scratch tray — are spaced evenly between the bottom of
  // the HUD and the top of the hand: four equal gaps (HUD→seats→center→tray→hand). Spacing
  // is by VISIBLE extent: the seat and tray are bordered boxes (their box IS what shows),
  // while the center cards and the hand cards are smaller than their boxes and sit centered,
  // so those two are measured by card height, not box height.
  const tSeatVisH = tSeatH;
  // Center band = the stock/discard slot's REAL visible height: top pad (0.14w) + card
  // (1.4w) + gap (0.1w) + the STOCK/DISCARD label row + bottom pad (0.1w) + borders. A
  // tray-height proxy was ~a label-row too short, which pinched the gaps around the center.
  const tStockLabel = Math.max(8, Math.round(lsCardW * 0.19));
  const tCenterVisH = Math.round(lsCardW * 1.74) + Math.round(tStockLabel * 1.2) + 2;
  const tHandCardH = lsCardW * CARD_ASPECT;
  const tHudBottom = Math.max(frameH * (LSd.logo.y + LSd.logo.h), hudBdTop + hudBdH);
  const tHandCardTop = frameH * LSd.hand.y + (frameH * LSd.hand.h - tHandCardH) / 2;
  const tRhythmGap = (tHandCardTop - tHudBottom - tSeatVisH - tCenterVisH - tTrayH) / 4;
  const tSeatY = Math.round(tHudBottom + tRhythmGap);
  const tCenterSlotTop = tHudBottom + 2 * tRhythmGap + tSeatVisH;
  const tCenterSlotCenter = tCenterSlotTop + tCenterVisH / 2;
  const tTrayTop = Math.round(tCenterSlotTop + tCenterVisH + tRhythmGap);
  // Center the stock/discard box on its slot (the box is taller than the cards, which sit
  // centered in it); keep the message/action 0.05 inset so they stay centered in the band.
  if (tabletLandscape) {
    const tableTopF = (tCenterSlotCenter - (frameH * LSd.table.h) / 2) / frameH;
    LSd.table = { ...LSd.table, y: tableTopF };
    LSd.message = { ...LSd.message, y: tableTopF + 0.05 };
    LSd.action = { ...LSd.action, y: tableTopF + 0.05 };
  }

  const tSeatGap = Math.round((frameW - 3 * tSeatW) / 4); // equal gaps == equal outer margins ⇒ middle seat centered
  const tSeatLeft = { sawyer: tSeatGap, parker: 2 * tSeatGap + tSeatW, emerson: 3 * tSeatGap + 2 * tSeatW };
  const tabletSeat = (k) => ({ position: 'absolute', left: tSeatLeft[k], top: tSeatY, width: tSeatW, height: tSeatH });
  // Tablet menu panel: a compact CENTERED modal (the margin-stretch panel fills the huge
  // iPad screen). Its left edge sits at the CENTER of Sawyer's seat box and its right edge
  // at the center of Emerson's (symmetric, since the seats are). T_MENU_H_FRAC is the
  // height knob; the ✕/‹ controls sit at the panel's own top-right corner.
  const T_MENU_H_FRAC = 0.58;
  const tMenuLeft = Math.round(tSeatGap + tSeatW / 2);
  const tMenuW = Math.round(2 * tSeatGap + 2 * tSeatW);
  const tMenuH = Math.round(frameH * T_MENU_H_FRAC);
  const tMenuTop = Math.round((frameH - tMenuH) / 2);
  const tMenuRightInset = frameW - (tMenuLeft + tMenuW); // for placing ✕/‹ at the panel's right edge
  // Dealer "D" badge size — a fixed fraction of the frame (NOT the card size), so
  // it stays constant regardless of card-size changes. Shared by the human's badge
  // on the table and the opponents' badges in their panels.
  const lsDealerSize = Math.round(frameH * 0.0487);
  // STOCK and DISCARD render at ONE fixed size that fits the LONGER word (DISCARD), so they
  // match exactly — no adjustsFontSizeToFit shrinking one of them out of line. The size is
  // capped to the slot's inner width so DISCARD (7 uppercase chars) fits on one line even on
  // the small cover screen (where the old 11px floor overflowed).
  const lsSlotPadX = Math.round(lsCardW * 0.14);
  const lsLabelAvail = (lsCardW + 24) - 2 * lsSlotPadX;   // slot inner width
  // DISCARD width ≈ 7 chars × ~0.64em + 6 × 0.5px tracking; invert to the largest fitting size.
  const lsSlotFit = Math.floor((lsLabelAvail - 3) / 4.5);
  // Tablet: let the STOCK/DISCARD labels grow to the largest size that still fits DISCARD
  // on the card (lsSlotFit), so they read properly on the big screen.
  const lsSlotCapK = tabletLandscape ? 0.19 : 0.14;
  const lsSlotLabel = Math.max(8, Math.min(Math.round(lsCardW * lsSlotCapK), lsSlotFit));
  const lsSlotLabelStyle = { fontSize: lsSlotLabel, lineHeight: Math.round(lsSlotLabel * 1.2), letterSpacing: 0.5, textAlign: 'center' };
  // Header + control fonts, each from its own box height.
  const lsLogoFont = Math.round(frameH * LSd.logo.h * 0.9 * tBoardFit);
  const lsRoundFont = Math.round(frameH * LSd.round.h * 0.5 * tBoardFit);
  // Tablet: the Score label + Wild number read too small on the big screen — bump those
  // by 1.4; the "WILD" word needs more, so it gets its own 2.0 factor (rank stays 1.4).
  // All landscape fonts also carry tBoardFit so they shrink with the board on smaller iPads.
  const lsHudFontK = tabletLandscape ? 1.4 : 1;
  const lsWildLabelK = tabletLandscape ? 2.0 : 1;
  const lsScoreFont = Math.round(frameH * LSd.score.h * 0.3 * lsHudFontK * tBoardFit);
  const lsWildLabelFont = Math.max(8, Math.round(frameH * LSd.wild.h * 0.22 * lsWildLabelK * tBoardFit));
  // The wild rank sits a touch above the WILD label size; its heavier weight (Black) and the
  // +3 make the number read clearly without the oversized look. (±1 here to fine-tune.)
  const lsWildRankFont = lsWildLabelFont + 3;
  // Tablet: the message + "Slide" button text reads a touch small, so nudge both up.
  const tBtnTextK = tabletLandscape ? 1.25 : 1;
  const lsMsgFont = Math.max(12, Math.round(frameH * LSd.message.h * 0.2 * tBtnTextK * tBoardFit));
  const lsActionFont = Math.max(13, Math.round(frameH * LSd.action.h * 0.3 * tBtnTextK * tBoardFit));
  // Portrait HUD sizing — match landscape exactly. Landscape sizes its HUD from the
  // landscape frame height, which is the device's short side (= this portrait window
  // WIDTH) minus the landscape safe-area. Deriving it here renders the portrait Wild,
  // Score and backdrop at the same pixel sizes as landscape; only the bar width differs.
  const ptHudFrameH = width - 23;
  const ptHudBackdropH = Math.round(ptHudFrameH * 0.088) - (tabletPortrait ? 9 : 0);
  const ptHudBoxH = Math.round(ptHudFrameH * LS.wild.h) - (tabletPortrait ? 9 : 0);
  // Even hug: left/right backdrop padding set to match the top/bottom gap around the buttons
  // (paddingVertical 3 + the backdrop-vs-button height slack, halved), so the white space is
  // uniform on all four sides — the buttons sit pinned to the ends via space-between.
  const ptHudEvenPad = Math.max(2, Math.round(3 + (ptHudBackdropH - 6 - ptHudBoxH) / 2) - 2);
  const ptWildRankFont = Math.round(ptHudFrameH * LS.wild.h * (tabletPortrait ? 0.44 : 0.40));
  const ptWildLabelFont = Math.max(8, Math.round(ptHudFrameH * LS.wild.h * (tabletPortrait ? 0.26 : 0.15)));
  const ptScoreFont = Math.round(ptHudFrameH * LS.score.h * 0.3);
  // Your dealer "D" in portrait: same size as landscape (landscape derives it from
  // its frame height, which is this proxy), so the badge is identical in both.
  const ptDealerSize = Math.round(ptHudFrameH * 0.0487);
  // Portrait / folded menu: a floating panel in the UPPER half (above the crease at
  // winH·FOLD_HINGE_FRAC), like the landscape panel — no grey scrim, nav glyphs in the
  // top-right control strip. Keeping it off the crease follows Apple's Duo guidance and
  // flows into laptop mode, where the content lives in the top half.
  const ptCreaseY = Math.round(winH * FOLD_HINGE_FRAC);
  // Tablet portrait moved the hamburger DOWN onto the HUD band, so the menu panel and its
  // ✕/‹ control strip follow it down (phone/Duo keep the top-of-frame spot). One source for
  // the hamburger's local top — shared by its render below and by the menu anchors here.
  const ptHamLocalTop = tabletPortrait ? (Math.round(width * 0.028) + 4 + Math.round(ptHudBackdropH / 2) - 18) : 6;
  // Portrait tablet font factor — the modal analogue of landscape's tUIK (≈0.74 on the mini,
  // 1.0 on a big iPad), so Menu / Rounds / Scores text scales like the landscape panels.
  const tUIKp = tabletPortrait ? Math.min(1, ptHudFrameH / 978) : 1;
  // Scores reads small at tUIKp and there's screen to spare, so the Scores modal (on-demand
  // AND the after-hand result) gets a larger factor of its own — ≥1.0 on any tablet portrait.
  const tUIKpScore = tabletPortrait ? Math.min(1.1, Math.max(1, ptHudFrameH / 900)) : 1;
  const ptHamScreenTop = insets.top + 2 + ptHamLocalTop;      // hamburger top in the menu's (screen) coords
  const ptStripTop = ptHamScreenTop + (LS_MENU_BTN_H + LS_MENU_STRIP_GAP); // ✕ one step below the hamburger
  // Tablet portrait: the panel top aligns with the ✕ (so the column reads hamburger → ✕ → panel
  // edge) and the panel is tall enough that Settings — the longest view — shows without scrolling.
  // Phone/Duo keep the hamburger-aligned top and the crease-bounded height.
  const ptMenuTop = tabletPortrait ? ptStripTop : ptHamScreenTop;
  const ptMenuH = tabletPortrait
    ? Math.round(winH * 0.70)
    : Math.max(160, ptCreaseY - FOLD_HINGE_GAP - 5 - ptMenuTop); // full gap (+5) so it clears the crease
  // Reserve a right strip for the vertical control column (hamburger / ✕ / ‹), then center
  // the panel on the players' cards in the width that's left — biased right toward them.
  const ptStripColW = 64;
  const ptMenuFrameW = width - ptStripColW;
  const ptMenuNudgeX = Math.round(width * 0.03);
  const ptMenuLeft = Math.round(ptMenuFrameW * 0.06) + ptMenuNudgeX;
  const ptMenuRight = (width - Math.round(ptMenuFrameW * 0.94)) - ptMenuNudgeX;
  // Landscape action-button text: center it in the tall button (the portrait
  // lineHeight/optical-lift nudge pushes it off-center when the button fills its box).
  const lsBtnTextStyle = { fontSize: lsActionFont, lineHeight: Math.round(lsActionFont * 1.12), transform: [{ translateY: 0 }] };
  // Portrait action-button text: same size/weight as landscape (btnText is already
  // 15/SemiBold) but with the centered lineHeight and no optical lift, so the label
  // sits dead-center now that the portrait button fills a tall box like landscape.
  const ptBtnTextStyle = { lineHeight: 17, transform: [{ translateY: 0 }] };
  // Hamburger: a dock control (like Hanger/TFL) — a square tied to frame height,
  // centered horizontally in the right safe-area inset band (where the clock +
  // wifi/battery cluster sits) and dropped just below it, so it tracks the island
  // through rotation instead of landing on a guessed %. Falls back to the top-right
  // corner on devices/simulators with no right inset.
  const lsMenuSide = Math.round(frameH * 0.065);
  // Shared anchor for the hamburger AND the stacked control-strip buttons below it, so the whole
  // vertical control column lines up in the strip. (Same expression the hamburger used inline.)
  // The wifi-band dock only applies when there IS a reserved side band — the Duo inner
  // screen, where the wifi/clock cluster lives in an ~84pt right inset. A tablet (iPad)
  // also hits innerOpenLandscape (large screen), but its status bar is on TOP and there
  // is no side inset (insets.right ~0), so the band dock would push the button off the
  // right edge. Gate the dock on an actual side band; without one, fall back to the
  // on-screen HUD-row placement (right edge at Emerson's card edge), same as the cover
  // screen. The ✕/‹ stack below inherits lsHamTop/lsHamRight.
  const innerSideBand = innerOpenLandscape && insets.right > 8;
  // Tablet: the hamburger (and the menu ✕/‹ controls) boundary is a square sized off the
  // SLIDE logo text height (× T_HAM_K), so the whole top line reads at one size. tHamScale
  // fits the bar-glyph inside that box; tCtrlBtn is the shared box used by all three controls.
  const T_HAM_K = 1.2;
  const lsHamBtnH = tabletLandscape ? Math.round(lsLogoFont * T_HAM_K) : LS_MENU_BTN_H;
  const tHamScale = tabletLandscape ? lsHamBtnH / 40 : 1;
  const tCtrlBtn = { width: lsHamBtnH, height: lsHamBtnH, paddingHorizontal: 0, paddingVertical: 0, alignItems: 'center', justifyContent: 'center', borderRadius: Math.round(lsHamBtnH * 0.3) };
  const lsHamTop = innerSideBand
    ? insets.top + LS_INNER_HAM_TOP
    : frameH * LS_MENU_TOP - lsHamBtnH / 2;
  const lsHamRight = innerSideBand
    ? -(insets.right + lsMenuSide) / 2 + frameW * LS_MENU_LEFT_NUDGE
    : (insets.right > 8
      ? -(insets.right + lsMenuSide) / 2 + frameW * LS_MENU_LEFT_NUDGE
      : frameW * (1 - (LS.emerson.x + LS.emerson.w)));
  const lsStripStep = lsHamBtnH + LS_MENU_STRIP_GAP; // vertical pitch of the stacked buttons
  // Menu panel: centered in the content area with the symmetric margins from the mockup.
  // When the reserved strip is on the LEFT (insets.left large), nudge the panel left + down
  // so its top-right corner clears the X button / reserved region.
  const stripLeft = isLandscape && insets.left > 8 && insets.right <= 8;
  const lsPanelDX = stripLeft ? Math.round(frameW * LS_PANEL_BDX) : 0;
  const lsPanelDY = stripLeft ? Math.round(frameH * LS_PANEL_BDY) : 0;
  const lsPanelTopDrop = innerSideBand ? LS_INNER_PANEL_TOP_DROP : 0;
  const lsPanelW = Math.round(frameW * (1 - 2 * LS_PANEL_MH));
  const lsPanelInnerW = lsPanelW - 32; // minus the panel's 16px horizontal padding, for the grid
  // ---- Reusable render pieces shared by the portrait + landscape layouts, so
  //      the table, message, and action button never diverge between them.
  //      (Hand/card sizing — lsFixedCardW / lsCardW / szLs — is computed above.) ----
  // Stock/discard pile size: landscape scales with its frame; portrait uses the fixed
  // card cap (NOT this round's shrinking card size) so the pile — and the center cluster
  // it sits in — keeps the same height every round and never shifts on the next deal.
  const slotCardW = isLandscape ? lsCardW : PT_CARD_CAP;
  const slotCardH = slotCardW * 1.4;
  // Folded control row: the action button between the two piles, which get pushed outward
  // by FOLD_PILE_GAP. (FOLD_ACTION_W/H, ACT_OPEN_H and foldActStyle are hoisted above the
  // early-return — see the morph hook.)
  const FOLD_PILE_GAP = 40;

  const stockPile = (
    <Pressable
      onPress={game.drawStock}
      disabled={!awaitingDraw || stockEmpty}
      style={[styles.slot, isLandscape && { width: slotCardW + 24, minWidth: 0, padding: Math.round(slotCardW * 0.14), paddingBottom: Math.round(slotCardW * 0.1), gap: Math.round(slotCardW * 0.1), borderRadius: 12 }, { borderColor: (awaitingDraw && !stockEmpty) ? theme.accent : theme.line, backgroundColor: theme.card }]}
    >
      <View style={{ width: slotCardW, height: slotCardH, alignItems: 'center', justifyContent: 'center' }}>
        {stockEmpty ? (
          <View style={[styles.emptySlot, { borderColor: theme.line, width: '100%', height: '100%' }]}>
            <Text style={[styles.emptyText, isLandscape && { fontSize: lsSlotLabel }, tabletPortrait && { fontSize: TP.dropFont }, { color: theme.inkSoft }]}>Empty</Text>
          </View>
        ) : (
          <CardBack width={slotCardW} />
        )}
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit={!isLandscape} style={[styles.slotLabel, isLandscape && lsSlotLabelStyle, tabletPortrait && { fontSize: TP.slotLabel }, { color: theme.inkSoft }]}>Stock</Text>
    </Pressable>
  );

  const discardPile = (
    <Animated.View ref={discardMeasureRef} onLayout={measureDiscard} style={[styles.slot, isLandscape && { width: slotCardW + 24, minWidth: 0, padding: Math.round(slotCardW * 0.14), paddingBottom: Math.round(slotCardW * 0.1), gap: Math.round(slotCardW * 0.1), borderRadius: 12 }, discardSlotStyle]}>
      <View style={{ width: slotCardW, height: slotCardH, alignItems: 'center', justifyContent: 'center' }}>
        {/* Your own pile's exposed top is a legal draw (the engine allows it, and
            when someone takes your top the card below surfaces here). So during
            your draw phase it's tappable, ringed in accent to show it's live. */}
        <Pressable
          onPress={() => { if (awaitingDraw && myDiscardTop) game.drawDiscard(0); }}
          disabled={!(awaitingDraw && myDiscardTop)}
          style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
        >
          {myDiscardTop ? (
            <Card rank={myDiscardTop.rank} suit={myDiscardTop.suit} width={slotCardW} />
          ) : (
            <View style={[styles.emptySlot, { borderColor: theme.line, width: '100%', height: '100%' }]}>
              <Text numberOfLines={2} style={[styles.emptyText, isLandscape && { fontSize: lsSlotLabel }, tabletPortrait && { fontSize: TP.dropFont, lineHeight: Math.round(TP.dropFont * 1.12) }, { color: theme.inkSoft }]}>{tabletPortrait ? 'Drop\nHere' : 'Drop Here'}</Text>
            </View>
          )}
        </Pressable>
        {awaitingDraw && myDiscardTop ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: -3, right: -3, top: -3, bottom: -3, borderWidth: 2, borderColor: theme.accent, borderRadius: Math.round(slotCardW * 0.14) }} />
        ) : null}
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit={!isLandscape} style={[styles.slotLabel, isLandscape && lsSlotLabelStyle, tabletPortrait && { fontSize: TP.slotLabel }, { color: theme.inkSoft }]}>Discard</Text>
    </Animated.View>
  );

  const stockDiscard = <>{stockPile}{discardPile}</>;

  // The message box always shows the status line now. Laid-down melds render in
  // the hand area (both orientations), not here — so the box no longer swaps to a
  // meld tray on your final turn.
  const msgInner = (
    <>
      <Text numberOfLines={3} adjustsFontSizeToFit style={[styles.msgText, isLandscape && { fontSize: lsMsgFont }, tabletPortrait && { fontSize: TP.msgFont }, { color: theme.inkSoft }]}>{shortMessage}</Text>
    </>
  );

  // The action button's label / color / handler depend only on game phase — captured
  // here once so it can render as the wide pill (portrait/landscape) OR the square
  // between the piles (folded) without duplicating the phase logic.
  const actionSpec =
    state.phase === 'scoring' ? { onPress: () => { if (game.nextRound) game.nextRound(); }, label: 'Next Round →', bg: theme.ink, color: theme.paper } :
    state.phase === 'gameOver' ? { onPress: () => startNewGame(), label: 'New Game', bg: theme.ink, color: theme.paper } :
    game.canSlide ? { onPress: game.slide, label: 'Slide', bg: theme.accent, color: '#ffffff' } :
    (game.canLayDown && game.hasLayableMeld) ? { onPress: () => { if (layValid) { game.layMeld(selected); setSelected([]); } }, label: 'Lay Down', bg: layValid ? theme.accent : theme.line, color: layValid ? '#ffffff' : theme.inkSoft, disabled: !layValid } :
    { label: idleLabel, bg: theme.line, color: theme.inkSoft, idle: true };

  const actionButton = actionSpec.idle ? (
    <View style={[styles.slideBtn, isLandscape && styles.slideBtnLs, tabletPortrait && { paddingVertical: TP.actPadV }, { backgroundColor: actionSpec.bg }]}>
      <Text style={[styles.btnText, (isLandscape ? lsBtnTextStyle : ptBtnTextStyle), tabletPortrait && { fontSize: TP.actFont, lineHeight: Math.round(TP.actFont * 1.3) }, { color: actionSpec.color }]} numberOfLines={1} adjustsFontSizeToFit={isLandscape}>{actionSpec.label}</Text>
    </View>
  ) : (
    <Pressable onPress={actionSpec.onPress} disabled={actionSpec.disabled} style={[styles.slideBtn, isLandscape && styles.slideBtnLs, tabletPortrait && { paddingVertical: TP.actPadV }, { backgroundColor: actionSpec.bg }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.btnText, (isLandscape ? lsBtnTextStyle : ptBtnTextStyle), tabletPortrait && { fontSize: TP.actFont, lineHeight: Math.round(TP.actFont * 1.3) }, { color: actionSpec.color }]}>{actionSpec.label}</Text>
    </Pressable>
  );

  // Upright action button for the folded layout — same spec, sits between the two piles,
  // label stacked to fill the taller button.
  const foldActionInner = (
    <Text numberOfLines={3} adjustsFontSizeToFit style={[styles.foldActionText, { color: actionSpec.color }]}>{actionSpec.label}</Text>
  );
  // Fills its wrapper (the animated foldActStyle View) so the morph controls the size.
  const foldedActionBtn = actionSpec.idle ? (
    <View style={[styles.slideBtnSq, { width: '100%', height: '100%', backgroundColor: actionSpec.bg }]}>{foldActionInner}</View>
  ) : (
    <Pressable onPress={actionSpec.onPress} disabled={actionSpec.disabled} style={[styles.slideBtnSq, { width: '100%', height: '100%', backgroundColor: actionSpec.bg }]}>{foldActionInner}</Pressable>
  );

  // Hand content shared by both layouts: portrait wraps it in the flex column,
  // landscape places it in its absolute box. Uses the active orientation's size.
  const activeSz = isLandscape ? szLs : sz;

  // ---- Lay-down display (landscape): once you've laid melds down on your post-
  //      slide turn, show them as scaled, tappable groups at the LEFT of the hand
  //      area with your remaining cards shifted to the right — one continuous row.
  //      Tap a group to take it back while it's still your turn to rework it. ----
  const laidMelds = me.meldsLaidDown || [];
  const inLayMode = laidMelds.length > 0 && hand.length > 0;
  // Orientation-appropriate budget for the laid-section + hand row: the hand's
  // available width and the normal (max) card width in this orientation.
  const layAvail = isLandscape ? lsAvail : available;
  const layFixedCardW = isLandscape ? lsFixedCardW : Math.round(sz.cardW);

  // The live hand uses a SINGLE Hand instance that stays at the same place in the
  // tree whether or not melds are laid — so its internal card order (your manual
  // arrangement) survives a lay-down instead of remounting and re-sorting.
  let handCardW = activeSz.cardW;
  let handOverlap = activeSz.overlap;
  let laidSection = null;
  // Portrait shows the laid melds in the scratch shelf (built below), so the hand
  // row keeps its normal card size and the center cluster stays anchored. Landscape
  // keeps the single combined row (laid melds to the left of the remaining hand).
  if (inLayMode && isLandscape) {
    const GROUP_GAP = 10;      // px between laid meld groups
    const SECTION_GAP = 22;    // px between the laid section and your remaining hand
    const GROUP_PADX = 16;     // meldGroup horizontal padding + border, per group
    const numMelds = laidMelds.length;
    const liveN = hand.length;
    // Slot cost at half-overlap: a k-card group spans 1 + (k-1)*0.5 card-widths; the
    // live hand is budgeted the same way so the whole row can share one card size.
    const laidSlots = laidMelds.reduce((s, m) => s + 1 + (m.length - 1) * 0.5, 0);
    const liveSlots = 1 + (liveN - 1) * 0.5;
    const gapsPx = Math.max(0, numMelds - 1) * GROUP_GAP + SECTION_GAP + numMelds * GROUP_PADX;
    // Largest card that fits the whole row, never bigger than the normal hand card.
    let layCardW = Math.floor(Math.min(layFixedCardW, (layAvail - gapsPx) / (laidSlots + liveSlots)));
    layCardW = Math.max(34, layCardW);
    const laidWidth = laidMelds.reduce(
      (w, m) => w + layCardW + (m.length - 1) * Math.round(layCardW * 0.5) + GROUP_PADX, 0
    ) + Math.max(0, numMelds - 1) * GROUP_GAP;
    const handAvail = Math.max(layCardW, layAvail - laidWidth - SECTION_GAP);
    const liveFlat = layCardW * liveN;
    const layOverlap = liveN > 1
      ? Math.min(layCardW * 0.6, Math.max(Math.round(layCardW * 0.5),
          liveFlat > handAvail ? (liveFlat - handAvail) / (liveN - 1) : Math.round(layCardW * 0.5)))
      : 0;
    handCardW = layCardW;
    handOverlap = layOverlap;

    // meldGroup adds paddingVertical:4 + 1px border, so its backdrop insets the card
    // graphics 5px from the bottom. Shift the laid section down by that inset so the
    // laid CARD GRAPHICS sit on the same baseline as the hand cards, with the
    // backdrop extending below instead of floating the cards up.
    const GROUP_V = 4 + 1;

    laidSection = (
      <View key="laid" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: GROUP_GAP, marginRight: SECTION_GAP, transform: [{ translateY: GROUP_V }] }}>
        <MeldGroups
          melds={laidMelds}
          theme={theme}
          wildRank={round.wild}
          cardW={layCardW}
          onPickUp={game.canLayDown ? game.pickUp : undefined}
        />
      </View>
    );
  }

  // Portrait: once you've slid, the laid melds live in the scratch shelf (the same
  // space the set-aside tray used), so the board doesn't reflow and the center
  // cluster stays put. When they don't all fit one row we spread them across TWO
  // rows — the shelf (row 1) and the hand area (row 2) — so neither row grows: the
  // leftover melds share the hand row with your remaining cards. Card size is the
  // largest that keeps both rows within the width.
  let trayLaidShelf = null;  // row 1 (the scratch shelf)
  let trayLaidHand = null;   // row 2 melds, rendered to the left of your hand
  if (!isLandscape && laidMelds.length > 0) {
    const GROUP_GAP = 10, GROUP_PADX = 16;
    const meldSpan = (m, w) => w + (m.length - 1) * Math.round(w * 0.5) + GROUP_PADX;
    const rowWidth = (melds, w, liveN) => {
      let tot = melds.reduce((s, m) => s + meldSpan(m, w), 0) + Math.max(0, melds.length - 1) * GROUP_GAP;
      if (liveN > 0) tot += (melds.length > 0 ? GROUP_GAP : 0) + w + (liveN - 1) * Math.round(w * 0.5);
      return tot;
    };
    const liveN = hand.length;
    let shelfMelds = laidMelds, handMelds = [], laidW = Math.round(trayCardW);
    // If everything fits the shelf in one row at full size, keep it on one row.
    if (rowWidth(laidMelds, laidW, 0) > available) {
      // Otherwise shrink until the melds split cleanly into two rows that both fit
      // (row 2 also has to hold the remaining hand).
      for (let w = Math.round(trayCardW); w >= 34; w -= 2) {
        const row1 = [], row2 = [];
        for (const m of laidMelds) (rowWidth([...row1, m], w, 0) <= available ? row1 : row2).push(m);
        if (rowWidth(row1, w, 0) <= available && rowWidth(row2, w, liveN) <= available) {
          shelfMelds = row1; handMelds = row2; laidW = w; break;
        }
        laidW = w; shelfMelds = row1; handMelds = row2; // keep the tightest attempt as fallback
      }
    }
    const mkRow = (melds) => (
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: GROUP_GAP }}>
        <MeldGroups melds={melds} theme={theme} wildRank={round.wild} cardW={laidW} onPickUp={game.canLayDown ? game.pickUp : undefined} />
      </View>
    );
    if (shelfMelds.length) trayLaidShelf = mkRow(shelfMelds);
    if (handMelds.length) {
      // meldGroup's paddingVertical:4 + 1px border insets its card graphics 5px from the
      // backdrop bottom. Push the laid melds DOWN by that inset (same as landscape) so the
      // CARD GRAPHICS bottom-align with the hand cards and the backdrop hangs below them.
      const GROUP_V = 4 + 1;
      trayLaidHand = <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: GROUP_GAP, marginRight: GROUP_GAP, transform: [{ translateY: GROUP_V }] }}><MeldGroups melds={handMelds} theme={theme} wildRank={round.wild} cardW={laidW} onPickUp={game.canLayDown ? game.pickUp : undefined} /></View>;
      // Match the live hand to the overflow melds so row 2 stays within the width.
      handCardW = laidW;
      handOverlap = Math.round(laidW * 0.5);
    }
  }

  // One Hand element, reused in both the plain and lay-down layouts so React keeps
  // the same instance (and its card order) across a lay-down.
  const handEl = (
    <Hand
      key="hand"
      cards={handMain}
      cardW={handCardW}
      overlap={handOverlap}
      canDiscard={awaitingDiscard}
      discardGuard={game.canLayDown && game.hasLayableMeld}
      selectable={game.canLayDown && game.hasLayableMeld}
      selectedIds={selected}
      onDiscard={game.discard}
      onDiscardBlocked={(id) => setPendingDiscard(id)}
      onToggleSelect={toggleSelect}
      onSetAside={useAside ? setAsideOne : undefined}
      asideRanges={asideRanges}
      hoverGroup={hoverGroup}
      trayActive={trayActive}
      dropActive={dropActive}
      dragActive={dragActive}
      discardRect={discardRect}
      trayRect={trayRect}
    />
  );

  // Fully slid out (landscape): scale the laid melds DOWN so every group fits the hand width in
  // one row — like the in-play hand does — instead of rendering at full size and clipping the
  // right-hand groups off the screen. Floors at 28px; below that the ScrollView still scrolls.
  let slidCardW = Math.round(activeSz.cardW);
  if (hand.length === 0 && isLandscape && me.meldsLaidDown && me.meldsLaidDown.length) {
    const GROUP_GAP = 10, GROUP_PADX = 14, CONTAINER_PADX = 8;
    const sm = me.meldsLaidDown;
    const slidSlots = sm.reduce((s, m) => s + 1 + (m.length - 1) * 0.5, 0); // half-overlap slot cost
    const gapsPx = Math.max(0, sm.length - 1) * GROUP_GAP + sm.length * GROUP_PADX + CONTAINER_PADX;
    slidCardW = Math.max(28, Math.floor(Math.min(lsFixedCardW, (lsAvail - gapsPx) / slidSlots)));
  }

  const handContent =
    hand.length > 0 ? (
      // Both orientations use this row (laid section + hand) so the Hand instance —
      // and your card arrangement — persists whether or not any melds are laid, and
      // the laid melds sit to the LEFT of your remaining cards instead of in the
      // message box. laidSection is null when nothing is laid, leaving just the hand.
      <View style={{ width: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' }}>
        {isLandscape ? laidSection : trayLaidHand}
        {handEl}
      </View>
    ) : me.meldsLaidDown && me.meldsLaidDown.length && isLandscape ? (
      // Finished/laid-down hand (landscape): show the melds at the SAME card size they
      // had in play — no "You slid" caption, since the laid-down groups already say
      // it. Scrolls if they run wide. Portrait shows these in the scratch shelf.
      <View style={{ flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ alignSelf: 'stretch' }}
          contentContainerStyle={styles.slidScroll}
        >
          <MeldGroups melds={me.meldsLaidDown} theme={theme} wildRank={round.wild} cardW={slidCardW} />
        </ScrollView>
      </View>
    ) : (!isLandscape && trayLaidHand) ? (
      // Finished (portrait): the overflow melds that didn't fit the shelf show here.
      <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        {trayLaidHand}
      </View>
    ) : (
      <Text style={[styles.emptyHand, { color: theme.inkSoft }]}>Hand empty.</Text>
    );

  // ---- Shared portrait/folded building blocks. The folded "laptop" layout reuses the
  //      exact same pieces as the portrait column, just split into two halves. ----
  const opponentsRow = (
    <View style={[styles.oppRow, { minHeight: OPP_ROW_RESERVE, alignItems: 'flex-start', marginTop: tabletPortrait ? 0 : PT_OPP_DOWN, transform: [{ translateX: PT_SHIFT_X }] }, tabletPortrait && { gap: TP.seatGap }]}>
      {topOpps.map((p) => (
        <OpponentPanel
          key={p.id}
          player={p}
          theme={theme}
          isDealer={state.dealerIndex === p.seat}
          isTurn={isOpponentTurn(p.seat)}
          drawable={awaitingDraw}
          cardW={sz.cardW}
          nameSize={Math.round(sz.cardW * 0.26)}
          dealerSize={Math.round(sz.cardW * 0.34)}
          // Tablet portrait: nudge the opponents' dealer "D" right 10 / up 5 off the default
          // corner (-8,-8). Phone portrait and folded keep the default.
          dealerBadgeStyle={tabletPortrait ? [styles.dealerBadgeOpp, { top: -13, right: -18 }] : undefined}
          onDraw={() => game.drawDiscard(p.seat)}
        />
      ))}
    </View>
  );

  const messageBox = (
    <View style={[styles.msg, styles.ptMsgBox, { width: ptCtrlW, height: tabletPortrait ? TP.msgH : PT_CTRL_H, backgroundColor: theme.card, borderColor: theme.line }]}>
      {msgInner}
    </View>
  );

  const feltRowBlock = <View style={styles.feltRow}>{stockDiscard}</View>;

  const actionWrap = (
    <View style={{ width: ptCtrlW }}>
      {actionButton}
      {iAmDealer ? (
        <DealerBadge
          theme={theme}
          size={ptDealerSize}
          // Tablet portrait: bottom of the badge flush with the action button's bottom
          // (bottom:0, since actionWrap's height IS the button), then nudged 20px left of
          // the phone-portrait spot (right -30 → -10). Phone portrait keeps its own placement.
          style={[
            { position: 'absolute', right: -Math.round(ptCtrlW * 0.25) - 30, bottom: -Math.round(ptDealerSize * 0.4) - 40, zIndex: 12 },
            tabletPortrait && { right: -Math.round(ptCtrlW * 0.25) - 10, bottom: 0 },
          ]}
        />
      ) : null}
    </View>
  );

  // Free-placed tray stacks: each sits at its drop point (window-x anchor → tray-local left,
  // centered under the finger), but the row is swept left→right with a gap so NO two stacks
  // overlap — a stack can never hide behind another. If the swept row runs past the tray's
  // right edge, the whole thing is pulled back inside.
  const trayStackW = (n) => (n - 1) * trayStep + trayCardW + 4;
  const trayInnerH = (trayRows - 1) * trayRowStep + Math.round(trayCardW * CARD_ASPECT) + 4;
  const TRAY_STACK_GAP = 12;
  const trayLefts = {};
  const trayTops = {};
  // Sweep each row independently left→right with a gap so stacks never overlap within a row;
  // top of each stack = its row * one row-step. Single-row trays just use row 0.
  for (let r = 0; r < trayRows; r++) {
    const items = asideGroups
      .map((g, gi) => ({ gi, row: g.row || 0, w: trayStackW(g.ids.length), want: Math.max(0, (g.x == null ? 0 : g.x) - trayWinLeft.current - trayCardW / 2) }))
      .filter((it) => it.row === r);
    items.sort((a, b) => a.want - b.want);
    let cursor = 0;
    items.forEach((it) => { const left = Math.max(it.want, cursor); trayLefts[it.gi] = left; trayTops[it.gi] = r * trayRowStep; cursor = left + it.w + TRAY_STACK_GAP; });
    const total = cursor - TRAY_STACK_GAP;
    const avail = trayWinWidth.current || total;
    if (total > avail) { const shift = total - avail; items.forEach((it) => { trayLefts[it.gi] = Math.max(0, trayLefts[it.gi] - shift); }); }
  }
  const shelfBlock = (useAside || laidMelds.length > 0) ? (
    <Animated.View ref={trayBandRef} onLayout={measureTrayBand} style={[styles.trayRow, { minHeight: tabletLandscape ? Math.round(lsCardW * CARD_ASPECT) + 16 : (tabletPortrait ? trayInnerH + 16 : TRAY_RESERVE) }, tabletLandscape && { alignSelf: 'stretch' }, useAside ? trayStyle : styles.trayRowLaid]}>
      {useAside ? (
        handAside.length ? (
          <View ref={trayRowRef} onLayout={measureTrayRow} style={[styles.trayRowInner, { height: trayInnerH }]}>
            {asideGroups.map((g, gi) => (
              <AsideGroup
                key={`g${gi}`}
                gi={gi}
                posStyle={{ position: 'absolute', left: trayLefts[gi] || 0, top: trayTops[gi] || 0 }}
                cards={g.ids.map((id) => cardById[id]).filter(Boolean)}
                cardW={trayCardW}
                step={trayStep}
                hotColor={theme.ok || theme.accent}
                hoverGroup={hoverGroup}
                hoverIndex={hoverIndex}
                trayDrag={trayDrag}
                asideRanges={asideRanges}
                onReorderWithin={onReorderWithin}
                onTrayAction={onTrayAction}
                onGroupLayout={onGroupLayout}
                selectable={game.canLayDown && game.hasLayableMeld}
                selectedIds={selected}
                onToggleSelect={toggleSelect}
                canDiscard={awaitingDiscard}
                discardGuard={game.canLayDown && game.hasLayableMeld}
                onDiscard={game.discard}
                onDiscardBlocked={(id) => setPendingDiscard(id)}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.trayHint, tabletLandscape && { fontSize: lsMsgFont }, tabletPortrait && { fontSize: TP.liftFont }, { color: theme.inkSoft }]}>Lift a card up here — drop it on a stack to join it, or on empty space to start one</Text>
        )
      ) : trayLaidShelf}
    </Animated.View>
  ) : null;

  const handBlock = (
    <Animated.View style={[styles.handWrap, { minHeight: HAND_RESERVE, marginBottom: PT_HAND_UP }, handZStyle]}>
      {handContent}
    </Animated.View>
  );

  // Folded "laptop" body: TOP half (standing display) = opponents + status; BOTTOM half
  // (flat on the desk) = stock/discard, action, scratch tray, hand. The top region is
  // sized so its base lands on the physical crease; a small dead band straddles it.
  const foldedLower = (
    <View style={{ flex: 1 }}>
      <View style={{ height: foldTopRegionH }}>
        <View style={{ height: FOLD_OPP_DOWN }} />
        <Animated.View style={foldOppStyle}>{opponentsRow}</Animated.View>
        <View style={{ flex: 1 }} />
        <Animated.View style={foldMsgStyle}>
          <View style={{ alignItems: 'center', marginBottom: FOLD_MSG_UP, transform: [{ translateX: PT_SHIFT_X }] }}>{messageBox}</View>
        </Animated.View>
      </View>
      <View style={{ height: FOLD_HINGE_GAP }} />
      {/* justifyContent flex-end pins the scratch + hand to the very bottom (same spot as
          portrait). When the bottom half is tight the spacer collapses and the control row
          rides UP toward the crease instead of shoving the hand down off its mark. */}
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        {/* Stock + discard pushed OUT to the edges, with the square action button in the
            middle between them — one row instead of the wide pill below the piles. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: FOLD_PILE_GAP, transform: [{ translateX: PT_SHIFT_X }] }}>
          {/* zIndex 2 on both piles so they layer ON TOP of the action button (zIndex 1) as they
              travel over it — otherwise the later sibling (discard) covers the button while the
              earlier one (stock) hides behind it. */}
          <Animated.View style={[foldStockStyle, { zIndex: 2 }]}>{stockPile}</Animated.View>
          {/* Fixed-width center slot. The action button MORPHS its width, which — if it were a
              plain flex child — would reflow the row and shove the piles sideways (fighting
              their own travel). So the slot's width is fixed at the folded button width and the
              morphing button is layered INSIDE it (overflow-centered), free to change size
              without moving anything. That folded width is also where the piles were measured,
              so the resting spread is unchanged and the piles ride only their own translate. */}
          <View style={{ width: FOLD_ACTION_W, alignItems: 'center', justifyContent: 'center', zIndex: 1 }}>
            <Animated.View style={foldActStyle}>{foldedActionBtn}</Animated.View>
          </View>
          <Animated.View style={[foldDiscardStyle, { zIndex: 2 }]}>{discardPile}</Animated.View>
          {/* Your dealer "D", shown in the folded layout too (lower-right of the controls). */}
          {iAmDealer ? (
            <DealerBadge theme={theme} size={ptDealerSize} style={{ position: 'absolute', right: 8, bottom: 6, zIndex: 12 }} />
          ) : null}
        </View>
        <View style={{ flex: 1 }} />
        {shelfBlock}
        {/* Match the open layout's shelf→hand spacing: portrait adds the content gap (9)
            on top of the shelf's marginBottom; the folded column has no gap, so add it. */}
        <View style={{ height: 9 }} />
        {handBlock}
      </View>
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.paper, paddingTop: insets.top + 2, paddingBottom: isLandscape ? insets.bottom : insets.bottom + FOOTER_BOTTOM_PAD, paddingLeft: lsPadL, paddingRight: lsPadR, minHeight: winH }]}>
      {SHOW_FOLD_DEBUG ? (() => {
        const scr = Dimensions.get('screen');
        const win = Dimensions.get('window');
        return (
          <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 2, left: 0, right: 0, alignItems: 'center', zIndex: 9999 }}>
            <View style={{ backgroundColor: 'rgba(0,0,0,0.78)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}>
              <Text style={{ color: '#fff', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 11, lineHeight: 15 }}>
                {`beat ${foldBeat}   chg ${foldChg}\n`}
                {`hinge ${hingeStr}\n`}
                {`win ${Math.round(width)}×${Math.round(winH)}  ar ${(winH / width).toFixed(3)}\n`}
                {`scr ${Math.round(scr.width)}×${Math.round(scr.height)}  winDim ${Math.round(win.width)}×${Math.round(win.height)}\n`}
                {`evt ${foldLast}\n`}
                {`ins T${Math.round(insets.top)} R${Math.round(insets.right)} B${Math.round(insets.bottom)} L${Math.round(insets.left)}  ${Platform.OS}`}
              </Text>
            </View>
          </View>
        );
      })() : null}
      {/* Everything above the footer lives in this flex region and spaces out
          within it — so the footer is always pinned to the bottom and never
          drifts when the hand empties on a slide. */}
      <View style={[styles.content, isLandscape && styles.contentLs]}>
      {/* Top bar — wordmark + menu with the round bar tucked beneath; one locked
          unit at the top. Everything below spaces evenly down to the footer. */}
      {isLandscape ? (
        <>
          {/* Unified backing card behind Wild / Round / Score (matches portrait). On a tablet
              it's computed to wrap the scaled buttons with even padding; the Duo keeps the
              original fixed card. */}
          {tabletLandscape ? (
            <View style={{ position: 'absolute', left: hudBdLeft, top: hudBdTop, width: hudBdW, height: hudBdH, backgroundColor: theme.card, borderColor: theme.line, borderWidth: 1, borderRadius: hudBdRadius }} />
          ) : (
            <View style={{ position: 'absolute', left: frameW * 0.22, top: frameH * 0.0135, width: frameW * 0.56, height: frameH * 0.088, backgroundColor: theme.card, borderColor: theme.line, borderWidth: 1, borderRadius: Math.round(frameH * 0.02) }} />
          )}
          {/* Header + Parker, each positioned absolutely by the LS layout map. */}
          <View style={[lsBox('logo'), styles.lsCenterBox]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.wordmark, { fontSize: lsLogoFont, color: theme.ink }]}>
              SL<Text style={{ color: theme.accent }}>I</Text>DE
            </Text>
          </View>

          <Pressable onPress={() => setShowRounds(true)} style={[lsBox('wild'), styles.lsWild, { borderColor: theme.accent }]}>
            <Text style={[styles.lsWildLabel, { fontSize: lsWildLabelFont, color: theme.accent }]}>Wild</Text>
            <Text style={[styles.lsWildRank, { fontSize: lsWildRankFont, color: theme.accent }]}>{round.wild}</Text>
          </Pressable>

          <View style={[lsBox('round'), styles.lsCenterBox]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.lsRoundText, { fontSize: lsRoundFont, color: theme.ink }]}>
              Round {round.round} of 12
            </Text>
            {round.mult > 1 ? (
              <Text numberOfLines={1} style={[styles.headerBonus, { fontSize: Math.round(lsRoundFont * 0.5), color: theme.accent }]}>
                {round.mult === 3 ? 'Triple Points' : 'Double Points'}
              </Text>
            ) : null}
          </View>

          <Pressable onPress={() => setShowScores(true)} style={[lsBox('score'), styles.lsBtnBox, { borderColor: theme.ink }]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreBtnText, { fontSize: lsScoreFont, color: theme.ink }]}>Score</Text>
          </Pressable>

          {/* Same button as portrait — the menuBtn box + <Hamburger> graphic.
              Vertically centered on the HUD band (LS_MENU_TOP). Horizontally: when the Dynamic
              Island is on the RIGHT (insets.right large → wide right margin), it docks into that
              right inset band (clear of the island, which sits low); when the island is on the
              LEFT (no right inset), it aligns its right edge with the Emerson card's right edge. */}
          <Pressable
            onPress={() => setMenuOpen((o) => !o)}
            hitSlop={10}
            style={[styles.menuBtn, tabletLandscape && tCtrlBtn, { position: 'absolute', top: lsHamTop, right: lsHamRight, zIndex: 60, borderColor: theme.line, backgroundColor: theme.card }]}
          >
            <Hamburger color={theme.ink} scale={tabletLandscape ? tHamScale : 1} />
          </Pressable>

          {oppMid ? (
            <View style={tabletLandscape ? tabletSeat('parker') : lsBox('parker')}>
              <OpponentPanel
                player={oppMid}
                theme={theme}
                isDealer={state.dealerIndex === oppMid.seat}
                isTurn={isOpponentTurn(oppMid.seat)}
                drawable={awaitingDraw}
                fill
                cardW={lsCardW}
                nameSize={lsOppNameSize}
                maxPanelW={tabletLandscape ? tSeatW : undefined}
                centerBody={tabletLandscape}
                dealerBadgeStyle={tabletLandscape ? [styles.dealerBadgeOpp, { top: -13, right: -18 }] : undefined}
                dealerSize={lsDealerSize}
                onDraw={() => game.drawDiscard(oppMid.seat)}
              />
            </View>
          ) : null}
        </>
      ) : (
      <>
      {/* Menu — decoupled from the header so it can sit just below the status
          icons (top-right), independent of where the title row lands. */}
      <Pressable
        onPress={() => setMenuOpen(true)}
        hitSlop={10}
        style={[styles.menuBtn, { position: 'absolute', top: ptHamLocalTop, right: 8, zIndex: 30, borderColor: theme.line, backgroundColor: theme.card }]}
      >
        <Hamburger color={theme.ink} />
      </Pressable>

      <View style={[styles.topBar, { marginTop: tabletPortrait ? Math.round(width * 0.028) : -Math.round(insets.top * 0.82) }]}>
      {/* One-row header, pulled up level with the status icons: SLIDE on the left,
          the inline Wild / Round / Score bar centered (unstacked, like landscape). A
          balanced right spacer keeps the round bar screen-centered without the menu. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
        <View style={{ minWidth: 92, justifyContent: 'center' }}>
          <Text style={[styles.wordmark, { color: theme.ink, marginLeft: 12 }]}>
            SL<Text style={{ color: theme.accent }}>I</Text>DE
          </Text>
        </View>
        <View style={{ flex: 1, alignItems: 'center', transform: [{ translateX: PT_SHIFT_X }] }}>
          <View style={[styles.roundBar, { minHeight: ptHudBackdropH, marginTop: 0, backgroundColor: theme.card, borderColor: theme.line }, tabletPortrait && { minWidth: Math.round(width * 0.58), justifyContent: 'space-between', paddingHorizontal: ptHudEvenPad }]}>
            <Pressable onPress={() => setShowRounds(true)} hitSlop={6}>
              <WildChip rank={round.wild} theme={theme} compact onLayout={onWildLayout} labelFont={ptWildLabelFont} rankFont={ptWildRankFont} height={ptHudBoxH} />
            </Pressable>
            {/* Round + Double Points stacked INSIDE the pill, like landscape. The pill
                is a fixed height, so the bonus line appears without resizing or shifting
                anything between normal and bonus rounds. */}
            <View style={{ alignItems: 'center', justifyContent: 'center', marginHorizontal: 11 }}>
              <Text numberOfLines={1} style={[styles.lsRoundText, { fontSize: tabletPortrait ? 25 : 16, color: theme.ink }]}>
                Round {round.round} of 12
              </Text>
              {round.mult > 1 ? (
                <Text numberOfLines={1} style={[styles.headerBonus, { fontSize: tabletPortrait ? 13 : 8, marginTop: 1, color: theme.accent }]}>
                  {round.mult === 3 ? 'Triple Points' : 'Double Points'}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => setShowScores(true)}
              style={[styles.scoreBtn, chipSize && { width: chipSize.width, height: chipSize.height }, { borderColor: theme.ink }]}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreBtnText, { fontSize: ptScoreFont, color: theme.ink }]}>
                Score
              </Text>
            </Pressable>
          </View>
        </View>
        <View style={{ minWidth: 92 }} />
      </View>
      </View>
      </>
      )}

      {/* Folded "laptop" posture: the HUD above stays put; everything else splits into
          the standing top half and the flat bottom half. Portrait blocks below are
          gated off (&& !folded) so this is the sole body when folded. */}
      {folded ? foldedLower : null}

      {/* Landscape side seats (Sawyer + Emerson) — one shared, absolutely
          positioned row anchored just below the header so the two are ALWAYS
          level with each other. SEAT_LIFT raises both; SEAT_SPREAD pushes both
          toward the edges. Decoupled from the message/action columns below so
          their differing heights can't desync the seats. box-none lets touches
          fall through the gap to the table while the panels stay tappable. */}
      {isLandscape ? (
        <>
          {oppLeft ? (
            <View style={tabletLandscape ? tabletSeat('sawyer') : lsBox('sawyer')}>
              <OpponentPanel
                player={oppLeft}
                theme={theme}
                isDealer={state.dealerIndex === oppLeft.seat}
                isTurn={isOpponentTurn(oppLeft.seat)}
                drawable={awaitingDraw}
                fill
                cardW={lsCardW}
                nameSize={lsOppNameSize}
                maxPanelW={tabletLandscape ? tSeatW : undefined}
                centerBody={tabletLandscape}
                dealerBadgeStyle={tabletLandscape ? [styles.dealerBadgeOpp, { top: -13, right: -18 }] : undefined}
                dealerSize={lsDealerSize}
                onDraw={() => game.drawDiscard(oppLeft.seat)}
              />
            </View>
          ) : null}
          {oppRight ? (
            <View style={tabletLandscape ? tabletSeat('emerson') : lsBox('emerson')}>
              <OpponentPanel
                player={oppRight}
                theme={theme}
                isDealer={state.dealerIndex === oppRight.seat}
                isTurn={isOpponentTurn(oppRight.seat)}
                drawable={awaitingDraw}
                fill
                cardW={lsCardW}
                nameSize={lsOppNameSize}
                maxPanelW={tabletLandscape ? tSeatW : undefined}
                centerBody={tabletLandscape}
                dealerBadgeStyle={tabletLandscape ? [styles.dealerBadgeOpp, { top: -13, right: -18 }] : undefined}
                dealerSize={lsDealerSize}
                onDraw={() => game.drawDiscard(oppRight.seat)}
              />
            </View>
          ) : null}
        </>
      ) : null}

      {/* Tablet portrait — even vertical rhythm (like landscape): four EQUAL flex gaps
          between the HUD-backdrop bottom and the hand top (HUD→seats→center→scratch→hand).
          This first one sits above the seats; the other three are below. Flexbox measures
          each band's real height, so the four gaps come out equal with no manual math. */}
      {tabletPortrait ? <View style={{ flex: 1 }} /> : null}

      {/* Top opponents — portrait only; landscape shows them in the header band,
          folded shows them in the top half. */}
      {!isLandscape && !folded ? opponentsRow : null}

      {/* Gap under the opponents. iPhone portrait pairs this 1 with PT_DROP below;
          tablet portrait makes every gap equal (flex 1). */}
      {!isLandscape && !folded ? <View style={{ flex: 1 }} /> : null}

      {/* Middle band. Landscape: message bubble | stock+discard | action button
          on one row. Portrait: the same three elements stacked vertically and
          centered — message, then stock/discard, then action button. */}
      {isLandscape ? (
        <>
          <View style={[lsBox('table'), styles.lsCenterBox]}>
            <View style={[styles.feltRow, { gap: Math.round(lsCardW * 0.24) }]}>{stockDiscard}</View>
            {/* Your dealer "D" floats in the white space just OUTSIDE the
                stock/discard box's lower-right — a fixed spot above your hand that
                reads as yours, not as part of the discard pile. */}
            {iAmDealer ? <DealerBadge theme={theme} style={{ position: 'absolute', bottom: -Math.round(frameH * 0.004), right: -(lsDealerSize + 8), zIndex: 10 }} size={lsDealerSize} /> : null}
          </View>
          <View style={[lsBox('message'), styles.msg, styles.lsCenterBox, { minHeight: 0, backgroundColor: theme.card, borderColor: theme.line }]}>
            {msgInner}
          </View>
          <View style={[lsBox('action'), styles.lsCenterBox]}>
            {actionButton}
          </View>
        </>
      ) : folded ? null : (
      <View style={[styles.ptMid, { transform: [{ translateX: PT_SHIFT_X }] }]}>
        {/* Message box above the stock/discard (between it and the opponents),
            action button below it (between it and your hand). Both are a fixed
            width so they read as centered pills, not full-width bars. */}
        {messageBox}
        {feltRowBlock}
        {actionWrap}
      </View>
      )}

      {/* Gap below the center cluster. iPhone portrait weights this PT_DROP so the
          cluster rides high and the hand drops to the bottom; tablet portrait keeps it
          equal (flex 1) for the even rhythm. */}
      {!isLandscape && !folded ? <View style={{ flex: tabletPortrait ? 1 : PT_DROP }} /> : null}

      {/* Set-aside tray (portrait): a shelf just above the hand. Folded uses it in the
          bottom half instead. */}
      {!isLandscape && !folded ? shelfBlock : null}

      {/* Tablet landscape: the set-aside tray, in its own band just above the hand
          (same shelf component as portrait). The board was scaled down to open this
          room. */}
      {tabletLandscape && shelfBlock ? (
        <View style={{ position: 'absolute', left: frameW * 0.03, top: tTrayTop, width: frameW * 0.94, height: tTrayH, alignItems: 'stretch', justifyContent: 'center', zIndex: 5 }}>
          {shelfBlock}
        </View>
      ) : null}

      {/* Tablet portrait — the fourth equal gap, between the scratch tray and the hand.
          iPhone portrait keeps the tray flush above the hand (no spacer here). */}
      {tabletPortrait ? <View style={{ flex: 1 }} /> : null}

      {/* Your hand. When you've slid, your hand is empty — so use that space to
          show the melds you laid down, sized to fit, rather than cramming them
          above the message. */}
      {isLandscape ? (
        <Animated.View style={[lsBox('hand'), styles.handWrap, handZStyle]}>
          {handContent}
        </Animated.View>
      ) : folded ? null : (
        <Animated.View style={[styles.handWrap, { minHeight: HAND_RESERVE, marginBottom: PT_HAND_UP }, handZStyle]}>
          {handContent}
        </Animated.View>
      )}

      {/* Landscape menu — an IN-TREE panel over the playable area (not a full-screen Modal), so the
          system control strip stays visible. Centered in the content area with the symmetric
          margins from the mockup; its close/back controls stack in the strip below the hamburger.
          Portrait/folded keep the bottom-sheet MenuOverlay below. */}
      {isLandscape && menuOpen ? (
        <>
          {/* Transparent catcher — still dismisses on an outside tap, but no grey dim, so the
              panel reads as floating over the board (its shadow does the lifting). */}
          <Pressable onPress={() => setMenuOpen(false)} style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent', zIndex: 45 }]} />
          <View style={[styles.lsMenuPanel, tabletLandscape
            ? { left: tMenuLeft, top: tMenuTop, width: tMenuW, height: tMenuH, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 18 }
            : {
                left: frameW * LS_PANEL_MH - lsPanelDX, right: frameW * LS_PANEL_MH + lsPanelDX,
                top: frameH * LS_PANEL_MV + lsPanelDY + lsPanelTopDrop, bottom: frameH * LS_PANEL_MV - lsPanelDY,
              }, {
            backgroundColor: theme.paper, borderColor: theme.line,
          }]}>
            <Text style={[styles.lsMenuTitle, tabletLandscape && { fontSize: Math.round(24 * tUIK), paddingBottom: 10 }, { color: theme.ink }]}>{menuView === 'settings' ? 'Settings' : menuView === 'stats' ? 'Stats' : menuView === 'how' ? 'How to Play' : 'Menu'}</Text>
            {/* flex wrapper bounds the body to the panel height so long views (Stats, Settings) scroll instead of spilling. Tablet: extra top padding drops the scroll clip line below the title + ✕/‹ controls so rising text doesn't crowd the header. */}
            <View style={[{ flex: 1, minHeight: 0 }, tabletLandscape && { paddingTop: Math.round(22 * tUIK) }]}>
              <MenuContent
                view={menuView} setView={setMenuView} theme={theme}
                mode={mode} setMode={setMode} cardBack={cardBack} setCardBack={setCardBack}
                playerNames={playerNames} setPlayerNames={setPlayerNames}
                randomizeOrder={randomizeOrder} setRandomizeOrder={setRandomizeOrder}
                onNewGame={startNewGame} onReplayIntro={onReplayIntro}
                history={game.history} onResetStats={game.resetStats}
                onClose={() => setMenuOpen(false)} availW={tabletLandscape ? tMenuW - 44 : lsPanelInnerW}
                tablet={tabletLandscape} uik={tUIK}
              />
            </View>
          </View>
          {/* X (close) + ‹ back. On tablet they sit at the compact panel's top-right corner;
              otherwise they stack below the hamburger in the control strip. */}
          <Pressable
            onPress={() => setMenuOpen(false)} hitSlop={10}
            style={[styles.menuBtn, tabletLandscape && tCtrlBtn, { position: 'absolute', top: tabletLandscape ? tMenuTop + 14 : lsHamTop + lsStripStep, right: tabletLandscape ? tMenuRightInset + 14 : lsHamRight, zIndex: 60, borderColor: theme.line, backgroundColor: theme.card }]}
          >
            <CloseGlyph color={theme.ink} scale={tabletLandscape ? tHamScale : 1} />
          </Pressable>
          {menuView !== 'menu' ? (
            <Pressable
              onPress={() => setMenuView('menu')} hitSlop={10}
              style={[styles.menuBtn, tabletLandscape && tCtrlBtn, { position: 'absolute', top: tabletLandscape ? tMenuTop + 14 : lsHamTop + lsStripStep * 2, right: tabletLandscape ? tMenuRightInset + 14 + lsHamBtnH + 10 : lsHamRight, zIndex: 60, borderColor: theme.line, backgroundColor: theme.card }]}
            >
              <BackGlyph color={theme.ink} scale={tabletLandscape ? tHamScale : 1} />
            </Pressable>
          ) : null}
        </>
      ) : null}
      </View>

      {resultOpen && (state.phase === 'scoring' || state.phase === 'gameOver') ? (
        <ResultOverlay
          state={state}
          theme={theme}
          shift={lsCenterShift}
          shiftY={foldOverlayShiftY}
          tablet={tabletPortrait}
          uik={tUIKpScore}
          cardW={tabletPortrait ? Math.min(560, Math.round(width * 0.74)) : 0}
          onDismiss={() => setResultOpen(false)}
        />
      ) : null}

      {showScores ? (
        <ScoresOverlay
          state={state}
          theme={theme}
          shift={0}
          shiftY={foldOverlayShiftY}
          maxH={tabletLandscape ? tMenuH : (tabletPortrait ? Math.round(winH * 0.86) : overlayMaxH)}
          cardW={tabletLandscape ? tMenuW : (tabletPortrait ? Math.min(560, Math.round(width * 0.74)) : overlayCardW)}
          fixed={overlayFixed}
          tablet={tabletLandscape || tabletPortrait}
          uik={tabletLandscape ? tUIK : tUIKpScore}
          onClose={() => setShowScores(false)}
        />
      ) : null}

      {showRounds ? (
        <RoundsOverlay state={state} theme={theme} shift={0} shiftY={foldOverlayShiftY} maxH={tabletLandscape ? tMenuH : (tabletPortrait ? Math.round(winH * 0.86) : overlayMaxH)} cardW={tabletLandscape ? tMenuW : (tabletPortrait ? Math.min(480, Math.round(width * 0.62)) : overlayCardW)} fixed={overlayFixed} tablet={tabletLandscape || tabletPortrait} uik={tabletLandscape ? tUIK : tUIKp} onClose={() => setShowRounds(false)} />
      ) : null}

      {pendingDiscard != null ? (
        <ConfirmDiscardOverlay
          theme={theme}
          shift={lsCenterShift}
          shiftY={foldOverlayShiftY}
          onLayDownFirst={() => setPendingDiscard(null)}
          onDiscardAnyway={() => { const id = pendingDiscard; setPendingDiscard(null); game.discard(id); }}
        />
      ) : null}

      {/* Portrait / folded: the bottom-sheet menu. Landscape uses the in-tree panel above. */}
      <MenuOverlay
        visible={menuOpen && !isLandscape}
        onClose={() => setMenuOpen(false)}
        onNewGame={startNewGame}
        onReplayIntro={onReplayIntro}
        history={game.history}
        onResetStats={game.resetStats}
        panelTop={ptMenuTop}
        panelHeight={ptMenuH}
        panelLeft={ptMenuLeft}
        panelRight={ptMenuRight}
        stripTop={ptStripTop}
        stripRight={lsPadR + 8}
        stripStep={lsStripStep}
        tablet={tabletPortrait}
        uik={tUIKp}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16 },
  content: { flex: 1, gap: 9 },
  contentLs: { position: 'relative' },
  lsCenterBox: { alignItems: 'center', justifyContent: 'center' },
  lsWild: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 2, borderRadius: 10, backgroundColor: alpha(ACCENT, 8) },
  lsWildLabel: { fontFamily: 'Outfit_700Bold', letterSpacing: 1, textTransform: 'uppercase' },
  lsWildRank: { fontFamily: 'Outfit_900Black' },
  lsBtnBox: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: 10 },
  slideBtnLs: { width: '100%', height: '100%', borderRadius: 14 },
  topBar: { zIndex: 12 },
  lsTopStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingVertical: 6 },
  lsTopBand: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: 6, paddingTop: 14, gap: 8, zIndex: 12 },
  lsRightCorner: { alignItems: 'flex-end', gap: 6 },
  lsRightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lsRightTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lsCorner: { alignItems: 'flex-start', gap: 6 },
  lsCornerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lsCornerRight: { alignItems: 'flex-end' },
  lsCornerTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lsRightCluster: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lsTopOpps: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 8, marginHorizontal: 8 },
  lsTopCenter: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  lsTopRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lsRoundText: { fontFamily: 'Outfit_700Bold', fontSize: 14 },
  loading: { alignItems: 'center', justifyContent: 'center' },
  wordmark: { fontFamily: 'Outfit_900Black', fontSize: 24, letterSpacing: -0.5 },

  menuBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  burger: { width: 20, height: 14, justifyContent: 'space-between', alignItems: 'flex-end' },
  burgerBar: { height: 2, borderRadius: 2, width: '100%' },
  burgerBarMid: { height: 2, borderRadius: 2, width: 13 }, // middle line shorter on the left; right edges align
  lsMenuPanel: { position: 'absolute', borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, zIndex: 50,
    shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 28, elevation: 16 },
  lsMenuTitle: { fontFamily: 'Outfit_700Bold', fontSize: 17, paddingBottom: 6 },

  // Round bar (compact)
  roundBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 3, paddingVertical: 3, marginTop: 8,
    minHeight: 42, // taller, like landscape — fits the stacked Round + Double Points line
  },
  wildChip: {
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 13, paddingVertical: 4,
    borderWidth: 2, borderRadius: 10, minWidth: 56,
    backgroundColor: alpha(ACCENT, 8),
  },
  wildLabel: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.4, textTransform: 'uppercase' },
  wildRank: { fontFamily: 'Outfit_900Black', fontSize: 22, lineHeight: 24, marginTop: 1 },
  wildChipLs: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, borderWidth: 2, borderRadius: 9, backgroundColor: alpha(ACCENT, 8) },
  wildLabelLs: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase' },
  wildRankLs: { fontFamily: 'Outfit_900Black', fontSize: 18 }, // no lineHeight → auto, so the rank centers on the label like landscape
  roundMeta: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  roundLabel: {
    fontFamily: 'Outfit_700Bold', fontSize: ROUND_SIZE, letterSpacing: 1.8,
    textTransform: 'uppercase', lineHeight: ROUND_SIZE + 2, marginBottom: 3,
    transform: [{ translateY: ROUND_NUDGE }],
  },
  roundValueRow: { flexDirection: 'row', alignItems: 'center', transform: [{ translateY: NUM_NUDGE }] },
  roundNumSlot: { minWidth: 24, paddingHorizontal: 2, alignItems: 'center' },
  roundNum: { fontFamily: 'Outfit_700Bold', fontSize: 18, lineHeight: 20 },
  roundOf: {
    fontFamily: 'Outfit_400Regular', fontSize: 12, marginHorizontal: 4,
    transform: [{ translateX: OF_NUDGE }],
  },
  roundBonus: {
    fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1,
    textTransform: 'uppercase', marginTop: 1,
  },
  headerBonus: {
    fontFamily: 'Outfit_700Bold', fontSize: 12, letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  scoreBtn: {
    alignItems: 'center', justifyContent: 'center',
    width: 70, height: 52,
    borderWidth: 2, borderRadius: 10,
  },
  scoreBtnText: { fontFamily: 'Outfit_700Bold', fontSize: 12, letterSpacing: 0.5, textTransform: 'uppercase' },

  // Opponents
  oppRow: { flexDirection: 'row', gap: 26, justifyContent: 'center', zIndex: 11 },
  oppRowLs: { justifyContent: 'center', gap: 10 },
  oppPanelLs: { flex: 0, width: OPP_CARD_W, height: OPP_CARD_H, paddingVertical: 3, paddingHorizontal: 5, gap: 2, borderRadius: 9, justifyContent: 'space-between' },
  oppNameLs: { fontSize: 11 },
  oppNameBandLs: { marginTop: -4, marginHorizontal: -5 },
  oppStatusLs: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 0.5, textTransform: 'uppercase' },
  oppStatusSlotLs: { height: 12, alignItems: 'center', justifyContent: 'center' }, // reserved space for "Slid ✓" — keeps panel height constant
  oppDiscardLs: { width: 38, height: 44, minHeight: 0, alignSelf: 'center' }, // fixed box: dash and card take the same room
  lsMidRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8, zIndex: 10 },
  lsMidLeft: { flex: 1, alignItems: 'flex-start', justifyContent: 'center' },
  lsMidRight: { flex: 1, alignItems: 'flex-end', justifyContent: 'center' },
  lsMsgBubble: { minHeight: 0, maxWidth: 200, paddingVertical: 6, paddingHorizontal: 12, transform: [{ translateY: MSG_LIFT }] },
  lsHeaderCenter: { alignItems: 'center', gap: 4, transform: [{ translateY: HEADER_LIFT }] },
  parkerNudge: { transform: [{ translateY: PARKER_LIFT }] },
  lsTableRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, zIndex: 10 },
  lsTableSide: { width: 216, alignItems: 'center', gap: 6 },
  // Shared side-seat row: absolute so it never disturbs the header/table/hand
  // space-between layout, and both seats sit on ONE baseline => always level.
  lsSeatRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: SEAT_ROW_TOP - SEAT_LIFT,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SEAT_EDGE - SEAT_SPREAD,
    zIndex: 11,
  },
  lsSeatSpacer: { width: OPP_CARD_W }, // holds a seat's slot when that opponent is absent
  lsTableCenter: { alignItems: 'center', justifyContent: 'center', transform: [{ translateY: TABLE_LIFT }] },
  lsActionSlot: { alignItems: 'center', justifyContent: 'center', transform: [{ translateY: ACTION_LIFT }] },
  slotLs: { padding: 6, gap: 3, width: 76, borderRadius: 10 },
  oppPanel: {
    flex: 1, maxWidth: 148, borderWidth: 2, borderRadius: 12,
    paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 6,
  },
  oppName: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  oppNameBand: {
    alignSelf: 'stretch', marginTop: -8, marginHorizontal: -6, paddingVertical: 4,
    borderTopLeftRadius: 10, borderTopRightRadius: 10, alignItems: 'center',
  },
  oppDiscard: {
    width: '100%', minHeight: 70, borderWidth: 1, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', padding: 4,
  },
  oppDash: { fontFamily: 'Outfit_600SemiBold', fontSize: 16 },

  // Dealer "D" badge positions (the badge itself is a drawn SVG — see DealerBadge).
  dealerBadgeOpp: { position: 'absolute', top: -8, right: -8, zIndex: 6 }, // overlaps panel corner

  // Laid-down melds (shown above the hand after a slide).
  meldGroup: { flexDirection: 'row', borderWidth: 1, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 6, alignItems: 'center' },
  slidScroll: { alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 10, paddingHorizontal: 4 },

  // Center play area (portrait): message box, stock+discard and action button
  // stacked vertically and centered. PT_GAP sets the breathing room between them.
  ptMid: { alignItems: 'center', gap: PT_GAP, zIndex: 10 },
  ptMsgBox: { minHeight: 0, paddingVertical: 8, paddingHorizontal: 10 },
  feltRow: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  slot: { borderWidth: 1, borderRadius: 12, padding: 10, alignItems: 'center', gap: 6, minWidth: 96 },
  emptySlot: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontFamily: 'Outfit_600SemiBold', fontSize: 11, textAlign: 'center', letterSpacing: 0.3 },
  slotLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase' },

  msg: { borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, minHeight: 64, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  msgText: { fontFamily: 'Outfit_400Regular', fontSize: 12, textAlign: 'center' },

  handWrap: { alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  handCards: { flexDirection: 'row', alignItems: 'flex-end', borderWidth: 2.5, borderColor: 'transparent', borderRadius: 16, padding: 6 },
  emptyHand: { fontFamily: 'Outfit_400Regular', fontSize: 13, paddingVertical: 40 },
  trayRow: { marginHorizontal: 6, marginBottom: 6, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 8, zIndex: 2 },
  // After sliding, the shelf holds the laid melds (display, not a drop target): keep
  // the same box so nothing shifts, but drop the dashed outline.
  trayRowLaid: { borderColor: 'transparent', borderStyle: 'solid' },
  trayRowInner: { alignSelf: 'stretch', position: 'relative' },
  trayGroup: { position: 'relative', borderWidth: 2, borderColor: 'transparent', borderRadius: 10 },
  stackCard: { position: 'absolute', left: 0, top: 0 },
  trayHint: { fontFamily: 'Outfit_400Regular', fontSize: 11, textAlign: 'center' },

  slideBtn: { borderRadius: 16, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  slideBtnSq: { borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  foldActionText: { fontFamily: 'Outfit_700Bold', fontSize: 18, lineHeight: 20, letterSpacing: 0.3, textAlign: 'center', includeFontPadding: false },
  btnText: { fontFamily: 'Outfit_600SemiBold', fontSize: 15, lineHeight: 26, textAlign: 'center', includeFontPadding: false, transform: [{ translateY: BTN_TEXT_NUDGE }] },

  // Overlays (results / scores)
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  overlayAbs: { position: 'absolute', zIndex: 1000, alignItems: 'center', justifyContent: 'center', padding: 28 },
  resultCard: { width: '100%', maxWidth: 360, borderWidth: 1, borderRadius: 20, padding: 22 },
  resultTitle: { fontFamily: 'Outfit_900Black', fontSize: 22, textAlign: 'center' },
  resultSub: { fontFamily: 'Outfit_400Regular', fontSize: 12, textAlign: 'center', marginTop: 4, marginBottom: 14 },
  resultRows: { gap: 0 },
  resultRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 11, borderBottomWidth: 1,
  },
  resultName: { fontFamily: 'Outfit_600SemiBold', fontSize: 15, flex: 1, marginRight: 12 },
  resultScore: { fontFamily: 'Outfit_600SemiBold', fontSize: 14 },
  resultTotal: { fontFamily: 'Outfit_700Bold', fontSize: 16 },
  // Aligned score columns: base "17 →" (faint), points "+34"/"Slid" (faint),
  // running total (bold). Fixed widths + right-align keep every row lined up.
  colPrefix: { fontFamily: 'Outfit_600SemiBold', fontSize: 14, width: 54, textAlign: 'right' },
  colPts: { fontFamily: 'Outfit_600SemiBold', fontSize: 14, width: 50, textAlign: 'right' },
  colTotal: { fontFamily: 'Outfit_700Bold', fontSize: 16, width: 52, textAlign: 'right', marginLeft: 10 },
  resultBtnText: { fontFamily: 'Outfit_700Bold', fontSize: 15, textAlign: 'center' },
  resultHint: { fontFamily: 'Outfit_400Regular', fontSize: 12, textAlign: 'center', marginTop: 18 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  resultBtnHalf: { flex: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  roundRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 10, marginBottom: 4 },
  roundIdx: { fontFamily: 'Outfit_700Bold', fontSize: 15, width: 24, textAlign: 'center' },
  roundWildChip: { width: 30, height: 30, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  roundWildText: { fontFamily: 'Outfit_900Black', fontSize: 14 },
  roundDeal: { flex: 1, fontFamily: 'Outfit_400Regular', fontSize: 13 },
  roundMult: { fontFamily: 'Outfit_700Bold', fontSize: 13, width: 34, textAlign: 'right' },
  roundStatus: { fontFamily: 'Outfit_700Bold', fontSize: 12, width: 32, textAlign: 'right' },
});
