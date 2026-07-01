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

import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, ScrollView, Alert, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS } from 'react-native-reanimated';
import * as G from '../lib/slideGame';
import { ROUNDS } from '../lib/slideRules';
import { useTheme, alpha } from '../theme/theme';
import { useSlideGame } from '../lib/useSlideGame';
import Card from './Card';
import CardBack from './CardBack';
import Hand from './Hand';
import DraggableDiscard from './DraggableDiscard';
import MenuOverlay from './MenuOverlay';

// --- Top-bar tuning knobs (tweak a value + reload) ---
const ROUND_NUDGE = -5; // vertical nudge for ROUND label, px. Negative = up.
const ROUND_SIZE = 10;  // font size of the ROUND label.
const OF_NUDGE = 0;     // horizontal nudge for "of", px. Negative = left, positive = right.
const NUM_NUDGE = 0;    // vertical nudge for the round numbers row, px. Negative = up.
const BTN_TEXT_NUDGE = -4; // optical lift for the button label — Outfit seats a touch low due to ascent headroom. Negative = up (more negative = higher in the button).
const CARD_ASPECT = 1.4;   // card height / width (matches Card.js viewBox 240×336)

// Accent color (plain 6-digit hex) + opacity percentages used around the table.
const ACCENT = '#b03a2e';

// Dealer indicator border. Uses a THEME color token so it adapts to light/dark
// automatically. Change the token to restyle: 'inkSoft' (grey), 'ink' (matches
// the SCORE button), 'accent' (vermilion), 'gold', 'line'.
const DEALER_TOKEN = 'inkSoft'; // theme color key for the dealer border
const DEALER_OPACITY = 40;      // border opacity, %

// Precomputed so the discard-glow worklet never calls alpha() on the UI thread.
const DISCARD_GLOW = alpha(ACCENT, 12);

const SIDE_SEAT_W = 104; // width reserved for a left/right opponent seat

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

function handCardSize(count, available, maxW = 82) {
  const cardW = Math.min(maxW, Math.max(54, available / (count * 0.62)));
  const totalFlat = cardW * count;
  const overlap = totalFlat > available ? (totalFlat - available) / (count - 1) : 18;
  return { cardW, overlap: Math.min(overlap, cardW * 0.55) };
}

function Hamburger({ color }) {
  return (
    <View style={styles.burger}>
      <View style={[styles.burgerBar, { backgroundColor: color }]} />
      <View style={[styles.burgerBarMid, { backgroundColor: color }]} />
      <View style={[styles.burgerBar, { backgroundColor: color }]} />
    </View>
  );
}

function WildChip({ rank, theme, onLayout, compact }) {
  if (compact) {
    return (
      <View onLayout={onLayout} style={[styles.wildChipLs, { borderColor: theme.accent }]}>
        <Text style={[styles.wildLabelLs, { color: theme.accent }]}>Wild</Text>
        <Text style={[styles.wildRankLs, { color: theme.accent }]}>{rank}</Text>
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

// A held-hand illusion: three card backs fanned from a low pivot, echoing the
// app icon's three-card fan. Purely decorative — not the real card count.
function CardFan({ width = 15 }) {
  const fan = [
    { a: -24, dx: -12 },
    { a: 0, dx: 0 },
    { a: 24, dx: 12 },
  ];
  return (
    <View
      style={{
        width: width + 50, height: 24,
        alignItems: 'center', justifyContent: 'flex-end',
        transform: [{ rotate: '180deg' }],
      }}
    >
      {fan.map((c, i) => (
        <View key={i} style={{ position: 'absolute', bottom: 0, transform: [{ translateX: c.dx }] }}>
          <View style={{ transformOrigin: 'center bottom', transform: [{ rotate: `${c.a}deg` }] }}>
            <CardBack width={width} shadow={false} />
          </View>
        </View>
      ))}
    </View>
  );
}

// One AI opponent: name, fanned hand (or SLID), own discard. Dealer gets a border.
function DealerBadge({ theme, style }) {
  return (
    <View style={[styles.dealerBadge, { backgroundColor: theme.ink }, style]}>
      <Text style={[styles.dealerBadgeText, { color: '#ffffff' }]}>D</Text>
    </View>
  );
}

function OpponentPanel({ player, theme, isDealer, isTurn, onDraw, drawable, isFirstSlider, compact }) {
  // Border WIDTH is constant so the panel never changes size between turns; the
  // active turn shows an accent border. The dealer is marked with the D chip.
  const borderColor = isTurn ? theme.accent : theme.line;
  return (
    <View
      style={[
        styles.oppPanel,
        compact && styles.oppPanelLs,
        { borderColor, backgroundColor: theme.card },
      ]}
    >
      {isDealer ? <DealerBadge theme={theme} style={styles.dealerBadgeOpp} /> : null}
      {player.slid && isFirstSlider ? (
        // The FIRST player to slide gets a crimson name band so the endgame is
        // impossible to miss. Later sliders just show the "Slid ✓" status below.
        // Negative margins pull it flush to the panel's inner edges.
        <View style={[styles.oppNameBand, compact && styles.oppNameBandLs, { backgroundColor: theme.accent }]}>
          <Text numberOfLines={1} style={[styles.oppName, compact && styles.oppNameLs, { color: theme.card }]}>
            {player.name}
          </Text>
        </View>
      ) : (
        <Text numberOfLines={1} style={[styles.oppName, compact && styles.oppNameLs, { color: theme.ink }]}>
          {player.name}
        </Text>
      )}

      {compact ? (
        // Fixed-height status slot — ALWAYS reserved so the panel is the same
        // height whether or not the player has slid. This is why Sawyer/Emerson
        // match Parker, and why a panel never grows the moment its player slides.
        <View style={styles.oppStatusSlotLs}>
          {player.slid ? (
            <Text style={[styles.oppStatusLs, { color: theme.ok }]}>Slid ✓</Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.oppMid}>
          {player.slid ? (
            <Text style={[styles.oppStatus, { color: theme.ok }]}>Slid ✓</Text>
          ) : (
            <CardFan width={15} />
          )}
        </View>
      )}

      <View
        style={[
          styles.oppDiscard,
          compact && styles.oppDiscardLs,
          { borderColor: drawable && player.discard ? theme.accent : theme.line },
        ]}
      >
        {player.discard ? (
          <DraggableDiscard
            card={player.discard}
            width={compact ? 24 : 46}
            drawable={drawable}
            onDraw={onDraw}
          />
        ) : (
          <Text style={[styles.oppDash, { color: theme.inkSoft }]}>—</Text>
        )}
      </View>
    </View>
  );
}

// Round-end / game-over results. Score-only: tap anywhere to close. This is an
// in-tree absolute overlay (NOT a native <Modal>) on purpose — a transparent
// iOS Modal can leave a native layer that swallows the first touch on the view
// underneath after it dismisses, which was killing the footer's Next Round
// button. As a plain View it just unmounts, so the board is instantly live.
function ResultOverlay({ state, theme, onDismiss, insets }) {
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

  return (
    <Pressable
      onPress={onDismiss}
      style={[
        styles.overlayAbs,
        {
          backgroundColor: theme.overlay,
          // Cancel the root's padding so the scrim is full-bleed.
          top: -(insets.top + 2),
          left: -16,
          right: -16,
          bottom: 0,
        },
      ]}
    >
        <View style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line }]}>
          <Text style={[styles.resultTitle, { color: theme.ink }]}>
            {isOver ? `${standings[0].name} wins!` : `Round ${snap ? snap.round : ''} complete`}
          </Text>
          {!isOver && snap ? (
            <Text style={[styles.resultSub, { color: theme.inkSoft }]}>
              Wild was {snap.wild}{snap.mult > 1 ? `  ·  ×${snap.mult}` : ''}
            </Text>
        ) : (
          <Text style={[styles.resultSub, { color: theme.inkSoft }]}>Final standings — low score wins</Text>
        )}

        <View style={styles.resultRows}>
          {rows.map((r, i) => (
            <View key={i} style={[styles.resultRow, { borderColor: theme.line }]}>
              <Text style={[styles.resultName, { color: theme.ink }]} numberOfLines={1}>
                {i === 0 ? '★ ' : ''}{r.name}
              </Text>
              {isOver ? (
                <Text style={[styles.colTotal, { color: theme.ink }]} numberOfLines={1}>{r.primary}</Text>
              ) : (
                <>
                  <Text style={[styles.colPrefix, { color: theme.inkSoft }]} numberOfLines={1}>
                    {!r.slid && r.base != null ? `${r.base} →` : ''}
                  </Text>
                  <Text style={[styles.colPts, { color: theme.inkSoft }]} numberOfLines={1}>
                    {r.slid ? 'Slid' : `+${r.primary}`}
                  </Text>
                  <Text style={[styles.colTotal, { color: theme.ink }]} numberOfLines={1}>{r.total}</Text>
                </>
              )}
            </View>
          ))}
        </View>

        <Text style={[styles.resultHint, { color: theme.inkSoft }]}>Tap anywhere to close</Text>
        </View>
      </Pressable>
  );
}

// Tap-the-SCORE standings, available any time.
function ScoresOverlay({ state, theme, onClose, onHistory }) {
  const standings = G.standings(state);
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.overlay, { backgroundColor: theme.overlay }]} onPress={onClose}>
        <Pressable style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line }]}>
          <Text style={[styles.resultTitle, { color: theme.ink }]}>Scores</Text>
          <Text style={[styles.resultSub, { color: theme.inkSoft }]}>
            Through round {state.round} of 12 — low score wins
          </Text>
          <View style={styles.resultRows}>
            {standings.map((s, i) => (
              <View key={i} style={[styles.resultRow, { borderColor: theme.line }]}>
                <Text style={[styles.resultName, { color: theme.ink }]} numberOfLines={1}>
                  {i === 0 ? '★ ' : ''}{s.name}
                </Text>
                <Text style={[styles.resultTotal, { color: theme.ink }]}>{s.total}</Text>
              </View>
            ))}
          </View>
          <View style={styles.btnRow}>
            <Pressable onPress={onHistory} style={[styles.resultBtnHalf, { borderWidth: 1, borderColor: theme.line }]}>
              <Text style={[styles.resultBtnText, { color: theme.ink }]}>History</Text>
            </Pressable>
            <Pressable onPress={onClose} style={[styles.resultBtnHalf, { backgroundColor: theme.ink }]}>
              <Text style={[styles.resultBtnText, { color: theme.paper }]}>Done</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// The full 12-round schedule of wilds, deal sizes, and multipliers. Reachable
// any time by tapping the WILD chip. Finished rounds are dimmed; the current
// round is highlighted.
function RoundsOverlay({ state, theme, onClose }) {
  const cur = state.round;
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line }]}>
          <Text style={[styles.resultTitle, { color: theme.ink }]}>Rounds &amp; Wilds</Text>
          <Text style={[styles.resultSub, { color: theme.inkSoft }]}>
            The wild rank changes every round · jokers are always wild
          </Text>
          <ScrollView style={styles.roundsScroll} contentContainerStyle={{ paddingBottom: 4 }}>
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
                    isCurrent
                      ? { backgroundColor: alpha(ACCENT, 8), borderColor: theme.accent, borderWidth: 1.5 }
                      : { borderColor: theme.line, borderWidth: 1 },
                    done && { opacity: 0.5 },
                  ]}
                >
                  <Text style={[styles.roundIdx, { color: fg }]}>{rd.round}</Text>
                  <View style={[styles.roundWildChip, { borderColor: chipColor }]}>
                    <Text style={[styles.roundWildText, { color: chipColor }]}>{rd.wild}</Text>
                  </View>
                  <Text style={[styles.roundDeal, { color: fg }]}>{rd.deal} cards</Text>
                  <Text style={[styles.roundMult, { color: rd.mult > 1 ? theme.accent : theme.inkSoft }]}>
                    {rd.mult > 1 ? `×${rd.mult}` : ''}
                  </Text>
                  <Text style={[styles.roundStatus, { color: isCurrent ? theme.accent : theme.inkSoft }]}>
                    {done ? '✓' : isCurrent ? 'now' : ''}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
          <Pressable onPress={onClose} style={[styles.resultBtn, { backgroundColor: theme.ink }]}>
            <Text style={[styles.resultBtnText, { color: theme.paper }]}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// Soft guard against the classic live-play mistake: discarding on your post-
// slide final turn while you still hold a meld you could lay down, letting those
// cards count against you. We snap the card back and ask. "Lay down first" is
// the emphasized, recommended choice; "Discard anyway" honors intent.
function ConfirmDiscardOverlay({ theme, onLayDownFirst, onDiscardAnyway }) {
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onLayDownFirst}>
      <Pressable style={[styles.overlay, { backgroundColor: theme.overlay }]} onPress={onLayDownFirst}>
        <Pressable style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line }]}>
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

// Recent finished games (last 10, most recent first).
function HistoryOverlay({ history, theme, onClose }) {
  const fmt = (ts) => {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
        ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    } catch (e) { return ''; }
  };
  return (
    <Modal supportedOrientations={['landscape']} transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.resultCard, { backgroundColor: theme.paper, borderColor: theme.line }]}>
          <Text style={[styles.resultTitle, { color: theme.ink }]}>Recent games</Text>
          <Text style={[styles.resultSub, { color: theme.inkSoft }]}>
            {history.length ? `Last ${history.length} finished — low score wins` : 'Low score wins'}
          </Text>
          {history.length === 0 ? (
            <Text style={[styles.historyEmpty, { color: theme.inkSoft }]}>
              No finished games yet.
            </Text>
          ) : (
            <ScrollView style={styles.historyScroll} contentContainerStyle={{ paddingBottom: 4 }}>
              {history.map((g, gi) => (
                <View key={gi} style={[styles.historyGame, { borderColor: theme.line }]}>
                  <View style={styles.historyHead}>
                    <Text style={[styles.historyDate, { color: theme.inkSoft }]}>{fmt(g.date)}</Text>
                    <Text style={[styles.historyWinner, { color: theme.ink }]} numberOfLines={1}>★ {g.winner}</Text>
                  </View>
                  <View style={styles.historyScores}>
                    {(g.players || []).map((p, pi) => (
                      <Text key={pi} style={[styles.historyScore, { color: pi === 0 ? theme.ink : theme.inkSoft }]}>
                        {p.name} {p.total}
                      </Text>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
          <Pressable onPress={onClose} style={[styles.resultBtn, { backgroundColor: theme.ink }]}>
            <Text style={[styles.resultBtnText, { color: theme.paper }]}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// Laid-down melds, drawn as small overlapped card groups. Used both in the
// thin strip above a non-slider's hand and, larger, filling the empty hand
// area once you've slid out.
function MeldGroups({ melds, theme, cardW = 28, onPickUp }) {
  return melds.map((meld, gi) => {
    const inner = (
      <View style={[styles.meldGroup, { borderColor: theme.line, backgroundColor: theme.card }]}>
        {meld.map((c, ci) => (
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

// Space between the footer button and the bottom safe-area edge. Lower = button
// sits closer to the bottom (and opens the gap above it, below your hand);
// raise it to lift the button. Was 12.
const FOOTER_BOTTOM_PAD = 0;
// Spacer flex ratio above:below the hand. Higher = hand sits LOWER (closer to
// the button); lower = hand floats higher. 1 = dead-center in the free space.
const HAND_DROP = 0.4;

export default function TableScreen({ onReplayIntro }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height: winH } = useWindowDimensions();
  const isLandscape = width > winH;

  const game = useSlideGame(0);
  const { state } = game;


  const [menuOpen, setMenuOpen] = useState(false);
  const [showScores, setShowScores] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showRounds, setShowRounds] = useState(false);
  const [chipSize, setChipSize] = useState(null); // measured WILD box, copied to SCORE
  const [selected, setSelected] = useState([]);   // card ids selected for laying down
  const [pendingDiscard, setPendingDiscard] = useState(null); // card id awaiting a "discard anyway?" confirm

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
  useEffect(() => {
    setResultOpen(phase === 'scoring' || phase === 'gameOver');
  }, [phase, roundNo]);

  const onWildLayout = (e) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setChipSize((p) => (p && p.width === w && p.height === h ? p : { width: w, height: h }));
  };

  const dropActive = useSharedValue(0);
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

  const opponents = state.players.slice(1).map((p, k) => ({
    id: 'p' + (k + 1),
    seat: k + 1, // engine player index
    name: p.name,
    handCount: p.hand.length,
    discard: p.discardPile.length ? p.discardPile[p.discardPile.length - 1] : null,
    slid: p.hasSlid,
  }));

  const topOpps = opponents.slice(0, 3);
  const leftOpp = opponents[3] || null;
  const rightOpp = opponents[4] || null;
  const [oppLeft, oppMid, oppRight] = topOpps; // table seats: left, far (center), right

  const myTurn = game.isMyTurn;
  const awaitingDraw = myTurn && state.turnPhase === 'awaitingDraw';
  const awaitingDiscard = myTurn && state.turnPhase === 'awaitingDiscard';
  const iAmDealer = state.dealerIndex === 0;

  const available = width - 32;
  // Size the hand for the round's full draw (deal + 1) and hold that size all
  // round, so cards never resize as you discard or lay down. HAND_RESERVE fixes
  // the hand area's height, so it stays put when the hand empties on a slide.
  const sz = handCardSize(Math.max(round.deal + 1, hand.length), available, isLandscape ? 52 : 82);
  const HAND_RESERVE = Math.round(sz.cardW * CARD_ASPECT);

  // Status message
  let message;
  if (state.phase === 'scoring') {
    message = `Round ${round.round} complete`;
  } else if (state.phase === 'gameOver') {
    message = 'Game over';
  } else if (!myTurn) {
    const cur = state.players[state.currentPlayer];
    message = game.aiThinking.active ? `${cur.name} is thinking…` : `${cur.name}'s turn`;
  } else if (awaitingDraw) {
    message = "Your turn — tap the stock, or drag a card off an opponent's discard, to draw.";
  } else {
    if (game.canSlide) {
      message = 'Drag a card up to discard — or tap Slide to go out.';
    } else if (game.canLayDown && game.hasLayableMeld) {
      message = 'Someone slid! Lay down a meld (3+) if you want, then drag a card up to discard.';
    } else if (game.canLayDown) {
      message = 'Someone slid — your final turn. No melds to lay down, so drag a card up to discard.';
    } else {
      message = 'Drag a card up to discard.';
    }
  }

  // Concise status for the narrow landscape bubble (verbose `message` is too tall).
  let shortMessage;
  if (state.phase === 'scoring') shortMessage = `Round ${round.round} complete`;
  else if (state.phase === 'gameOver') shortMessage = 'Game over';
  else if (!myTurn) {
    const cur = state.players[state.currentPlayer];
    shortMessage = game.aiThinking.active ? `${cur.name} is thinking…` : `${cur.name}'s turn`;
  } else if (awaitingDraw) shortMessage = 'Your turn — draw a card.';
  else if (game.canSlide) shortMessage = 'Discard, or Slide to go out.';
  else if (game.canLayDown && game.hasLayableMeld) shortMessage = 'Lay down a meld, then discard.';
  else if (game.canLayDown) shortMessage = 'Final turn — discard.';
  else shortMessage = 'Drag a card up to discard.';

  // Short label for the disabled fallback button — the footer always shows a
  // button; when there's no action to take it greys out with a status hint.
  let idleLabel;
  if (!myTurn) {
    const cur = state.players[state.currentPlayer];
    idleLabel = game.aiThinking.active ? `${cur.name} is thinking…` : `${cur.name}'s turn`;
  } else if (awaitingDraw) {
    idleLabel = 'Tap the stock to draw';
  } else {
    idleLabel = 'Drag a card up to discard';
  }

  // A valid lay-down: 3+ selected cards forming a meld, leaving a card to discard.
  const layValid =
    game.canLayDown &&
    selected.length >= 3 &&
    game.checkMeld(selected) &&
    hand.length - selected.length >= 1;

  const isOpponentTurn = (seat) => state.phase === 'playing' && state.currentPlayer === seat;

  // ---- Reusable render pieces shared by the portrait + landscape layouts, so
  //      the table, message, and action button never diverge between them. ----
  const slotCardW = isLandscape ? 46 : 64;
  const slotCardH = slotCardW * 1.4;

  const stockDiscard = (
    <>
      <Pressable
        onPress={game.drawStock}
        disabled={!awaitingDraw}
        style={[styles.slot, isLandscape && styles.slotLs, { borderColor: awaitingDraw ? theme.accent : theme.line, backgroundColor: theme.card }]}
      >
        <View style={{ width: slotCardW, height: slotCardH, alignItems: 'center', justifyContent: 'center' }}>
          <CardBack width={slotCardW} />
        </View>
        <Text style={[styles.slotLabel, { color: theme.inkSoft }]}>Stock</Text>
      </Pressable>

      <Animated.View style={[styles.slot, isLandscape && styles.slotLs, discardSlotStyle]}>
        <View style={{ width: slotCardW, height: slotCardH, alignItems: 'center', justifyContent: 'center' }}>
          {myDiscardTop ? (
            <Card rank={myDiscardTop.rank} suit={myDiscardTop.suit} width={slotCardW} />
          ) : (
            <View style={[styles.emptySlot, { borderColor: theme.line, width: '100%', height: '100%' }]}>
              <Text style={[styles.emptyText, { color: theme.inkSoft }]}>Drop Here</Text>
            </View>
          )}
        </View>
        <Text style={[styles.slotLabel, { color: theme.inkSoft }]}>Discard</Text>
      </Animated.View>
    </>
  );

  const msgInner =
    me.meldsLaidDown && me.meldsLaidDown.length && hand.length > 0 ? (
      <View style={styles.laidTray}>
        <View style={styles.laidRow}>
          <MeldGroups
            melds={me.meldsLaidDown}
            theme={theme}
            cardW={me.meldsLaidDown.length >= 4 ? 22 : 26}
            onPickUp={game.canLayDown ? game.pickUp : undefined}
          />
        </View>
        <View style={styles.laidMeta}>
          <Text style={[styles.laidOk, { color: theme.ok }]}>Laid down ✓</Text>
          <Text style={[styles.laidHint, { color: theme.inkSoft }]}>tap to take back</Text>
        </View>
      </View>
    ) : (
      <>
        <Text style={[styles.msgText, { color: theme.inkSoft }]}>{isLandscape ? shortMessage : message}</Text>
        {iAmDealer ? <DealerBadge theme={theme} style={styles.dealerBadgeMsg} /> : null}
      </>
    );

  const actionButton =
    state.phase === 'scoring' ? (
      <Pressable
        onPress={() => { if (game.nextRound) game.nextRound(); }}
        style={[styles.slideBtn, { backgroundColor: theme.ink }]}
      >
        <Text style={[styles.btnText, { color: theme.paper }]}>Next Round →</Text>
      </Pressable>
    ) : state.phase === 'gameOver' ? (
      <Pressable onPress={() => game.newGame()} style={[styles.slideBtn, { backgroundColor: theme.ink }]}>
        <Text style={[styles.btnText, { color: theme.paper }]}>Start New Game</Text>
      </Pressable>
    ) : game.canSlide ? (
      <Pressable onPress={game.slide} style={[styles.slideBtn, { backgroundColor: theme.accent }]}>
        <Text style={[styles.btnText, { color: '#ffffff' }]}>Slide — Go Out!</Text>
      </Pressable>
    ) : game.canLayDown && game.hasLayableMeld ? (
      <Pressable
        onPress={() => { if (layValid) { game.layMeld(selected); setSelected([]); } }}
        disabled={!layValid}
        style={[styles.slideBtn, { backgroundColor: layValid ? theme.accent : theme.line }]}
      >
        <Text style={[styles.btnText, { color: layValid ? '#ffffff' : theme.inkSoft }]}>
          {selected.length < 3
            ? 'Select 3+ Cards to Lay Down'
            : layValid
              ? `Lay Down ${selected.length} Cards`
              : 'Not a Valid Meld'}
        </Text>
      </Pressable>
    ) : isLandscape ? null : (
      <View style={[styles.slideBtn, { backgroundColor: theme.line }]}>
        <Text style={[styles.btnText, { color: theme.inkSoft }]} numberOfLines={1}>{idleLabel}</Text>
      </View>
    );

  return (
    <View style={[styles.root, { backgroundColor: theme.paper, paddingTop: insets.top + 2, paddingBottom: isLandscape ? insets.bottom : 0, paddingLeft: Math.max(16, insets.left), paddingRight: Math.max(16, insets.right), minHeight: winH }]}>
      {/* Everything above the footer lives in this flex region and spaces out
          within it — so the footer is always pinned to the bottom and never
          drifts when the hand empties on a slide. */}
      <View style={[styles.content, isLandscape && styles.contentLs]}>
      {/* Top bar — wordmark + menu with the round bar tucked beneath; one locked
          unit at the top. Everything below spaces evenly down to the footer. */}
      {isLandscape ? (
        <View style={styles.lsTopBand}>
          {/* Left corner: wordmark and WILD chip on one line. */}
          <View style={styles.lsCorner}>
            <View style={styles.lsCornerRow}>
              <Text style={[styles.wordmark, { color: theme.ink }]}>
                SL<Text style={{ color: theme.accent }}>I</Text>DE
              </Text>
              <Pressable onPress={() => setShowRounds(true)} hitSlop={6}>
                <WildChip rank={round.wild} theme={theme} onLayout={onWildLayout} compact />
              </Pressable>
            </View>
            {round.mult > 1 ? (
              <Text style={[styles.headerBonus, { color: theme.accent }]}>
                {round.mult === 3 ? 'Triple Points' : 'Double Points'}
              </Text>
            ) : null}
          </View>

          {/* Center: round over the far-side seat (Parker). */}
          <View style={styles.lsHeaderCenter}>
            <Text style={[styles.lsRoundText, { color: theme.ink }]}>Round {round.round} of 12</Text>
            {oppMid ? (
              <View style={styles.parkerNudge}>
                <OpponentPanel
                  player={oppMid}
                  theme={theme}
                  isDealer={state.dealerIndex === oppMid.seat}
                  isTurn={isOpponentTurn(oppMid.seat)}
                  drawable={awaitingDraw}
                  isFirstSlider={state.firstSliderIndex === oppMid.seat}
                  compact
                  onDraw={() => game.drawDiscard(oppMid.seat)}
                />
              </View>
            ) : null}
          </View>

          {/* Right corner: Score and hamburger on one line (hamburger at the edge). */}
          <View style={styles.lsRightCorner}>
            <View style={styles.lsRightRow}>
              <Pressable
                onPress={() => setShowScores(true)}
                style={[styles.scoreBtn, chipSize && { width: chipSize.width, height: chipSize.height }, { borderColor: theme.ink }]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreBtnText, { color: theme.ink }]}>Score</Text>
              </Pressable>
              <Pressable
                onPress={() => setMenuOpen(true)}
                hitSlop={10}
                style={[styles.menuBtn, { borderColor: theme.line, backgroundColor: theme.card }]}
              >
                <Hamburger color={theme.ink} />
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
      <View style={styles.topBar}>
      {/* Header */}
      <View style={styles.bar}>
        <Text style={[styles.wordmark, { color: theme.ink }]}>
          SL<Text style={{ color: theme.accent }}>I</Text>DE
        </Text>
        <Pressable
          onPress={() => setMenuOpen(true)}
          hitSlop={10}
          style={[styles.menuBtn, { borderColor: theme.line, backgroundColor: theme.card }]}
        >
          <Hamburger color={theme.ink} />
        </Pressable>
      </View>

      {/* Double/Triple points notice — sits between the header line and the
          round box on Q/K/A rounds, centered. */}
      {round.mult > 1 ? (
        <View style={styles.bonusRow}>
          <Text style={[styles.headerBonus, { color: theme.accent }]}>
            {round.mult === 3 ? 'Triple Points' : 'Double Points'}
          </Text>
        </View>
      ) : null}

      {/* Round bar (compact) */}
      <View style={[styles.roundBar, { backgroundColor: theme.card, borderColor: theme.line }]}>
        <Pressable onPress={() => setShowRounds(true)} hitSlop={6}>
          <WildChip rank={round.wild} theme={theme} onLayout={onWildLayout} />
        </Pressable>
        <View style={styles.roundMeta}>
          <Text style={[styles.roundLabel, { color: theme.inkSoft }]}>Round</Text>
          <View style={styles.roundValueRow}>
            <View style={styles.roundNumSlot}>
              <Text numberOfLines={1} style={[styles.roundNum, { color: theme.ink }]}>{round.round}</Text>
            </View>
            <Text style={[styles.roundOf, { color: theme.inkSoft }]}>of</Text>
            <View style={styles.roundNumSlot}>
              <Text numberOfLines={1} style={[styles.roundNum, { color: theme.ink }]}>12</Text>
            </View>
          </View>
        </View>
        <Pressable
          onPress={() => setShowScores(true)}
          style={[styles.scoreBtn, chipSize && { width: chipSize.width, height: chipSize.height }, { borderColor: theme.ink }]}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.scoreBtnText, { color: theme.ink }]}>
            Score
          </Text>
        </Pressable>
      </View>
      </View>
      )}

      {/* Landscape side seats (Sawyer + Emerson) — one shared, absolutely
          positioned row anchored just below the header so the two are ALWAYS
          level with each other. SEAT_LIFT raises both; SEAT_SPREAD pushes both
          toward the edges. Decoupled from the message/action columns below so
          their differing heights can't desync the seats. box-none lets touches
          fall through the gap to the table while the panels stay tappable. */}
      {isLandscape ? (
        <View style={styles.lsSeatRow} pointerEvents="box-none">
          {oppLeft ? (
            <OpponentPanel
              player={oppLeft}
              theme={theme}
              isDealer={state.dealerIndex === oppLeft.seat}
              isTurn={isOpponentTurn(oppLeft.seat)}
              drawable={awaitingDraw}
              isFirstSlider={state.firstSliderIndex === oppLeft.seat}
              compact
              onDraw={() => game.drawDiscard(oppLeft.seat)}
            />
          ) : (
            <View style={styles.lsSeatSpacer} />
          )}
          {oppRight ? (
            <OpponentPanel
              player={oppRight}
              theme={theme}
              isDealer={state.dealerIndex === oppRight.seat}
              isTurn={isOpponentTurn(oppRight.seat)}
              drawable={awaitingDraw}
              isFirstSlider={state.firstSliderIndex === oppRight.seat}
              compact
              onDraw={() => game.drawDiscard(oppRight.seat)}
            />
          ) : (
            <View style={styles.lsSeatSpacer} />
          )}
        </View>
      ) : null}

      {/* Top opponents — portrait only; landscape shows them in the header band. */}
      {!isLandscape ? (
      <View style={styles.oppRow}>
        {topOpps.map((p) => (
          <OpponentPanel
            key={p.id}
            player={p}
            theme={theme}
            isDealer={state.dealerIndex === p.seat}
            isTurn={isOpponentTurn(p.seat)}
            drawable={awaitingDraw}
            isFirstSlider={state.firstSliderIndex === p.seat}
            onDraw={() => game.drawDiscard(p.seat)}
          />
        ))}
      </View>
      ) : null}

      {/* Middle band. Landscape: message bubble | stock+discard | action button
          on one row, so nothing is pinned to the bottom. Portrait: the classic
          centered table with optional side seats. */}
      {isLandscape ? (
        <View style={styles.lsTableRow}>
          {/* Left column: message bubble (seat moved to the shared row above). */}
          <View style={styles.lsTableSide}>
            <View style={[styles.msg, styles.lsMsgBubble, { backgroundColor: theme.card, borderColor: theme.line }]}>
              {msgInner}
            </View>
          </View>

          {/* Center: the table (stock + discard). */}
          <View style={styles.lsTableCenter}>
            <View style={styles.feltRow}>{stockDiscard}</View>
          </View>

          {/* Right column: action button (seat moved to the shared row above). */}
          <View style={styles.lsTableSide}>
            <View style={styles.lsActionSlot}>{actionButton}</View>
          </View>
        </View>
      ) : (
      <View style={styles.tableRow}>
        {leftOpp ? (
          <View style={styles.sideCol}>
            <OpponentPanel
              player={leftOpp}
              theme={theme}
              isDealer={state.dealerIndex === leftOpp.seat}
              isTurn={isOpponentTurn(leftOpp.seat)}
              drawable={awaitingDraw}
              isFirstSlider={state.firstSliderIndex === leftOpp.seat}
              compact={isLandscape}
              onDraw={() => game.drawDiscard(leftOpp.seat)}
            />
          </View>
        ) : null}

        <View style={styles.tableCenter}>
          <View style={styles.feltRow}>{stockDiscard}</View>
        </View>

        {rightOpp ? (
          <View style={styles.sideCol}>
            <OpponentPanel
              player={rightOpp}
              theme={theme}
              isDealer={state.dealerIndex === rightOpp.seat}
              isTurn={isOpponentTurn(rightOpp.seat)}
              drawable={awaitingDraw}
              isFirstSlider={state.firstSliderIndex === rightOpp.seat}
              compact={isLandscape}
              onDraw={() => game.drawDiscard(rightOpp.seat)}
            />
          </View>
        ) : null}
      </View>
      )}

      {/* Status slot — fixed height. Normally shows the turn prompt. Once you've
          laid a meld on your final turn (and still hold cards), the same slot
          swaps to a horizontally-scrollable tray of those melds, so nothing
          below it shifts. The old separate strip above the hand is gone. */}
      {!isLandscape ? (
      <View style={[styles.msg, { backgroundColor: theme.card, borderColor: theme.line }]}>
        {msgInner}
      </View>
      ) : null}

      {/* Flexible spacers above + below the hand split the leftover height by
          HAND_DROP:1, so the hand sits low (near the button) with a gap above
          it rather than jammed against it. Top cluster stays anchored. */}
      {!isLandscape ? <View style={{ flex: HAND_DROP }} /> : null}

      {/* Your hand. When you've slid, your hand is empty — so use that space to
          show the melds you laid down, sized to fit, rather than cramming them
          above the message. */}
      <Animated.View style={[styles.handWrap, { minHeight: HAND_RESERVE }, isLandscape && { transform: [{ translateY: HAND_LIFT }] }, handZStyle]}>
        {hand.length > 0 ? (
          <Hand
            cards={hand}
            cardW={sz.cardW}
            overlap={sz.overlap}
            canDiscard={awaitingDiscard}
            discardGuard={game.canLayDown && game.hasLayableMeld}
            selectable={game.canLayDown && game.hasLayableMeld}
            selectedIds={selected}
            onDiscard={game.discard}
            onDiscardBlocked={(id) => setPendingDiscard(id)}
            onToggleSelect={toggleSelect}
            dropActive={dropActive}
            dragActive={dragActive}
          />
        ) : me.meldsLaidDown && me.meldsLaidDown.length ? (
          <View style={styles.slidMelds}>
            <Text style={[styles.slidCaption, { color: theme.ok }]}>
              {me.hasSlid ? 'You slid ✓' : 'Laid down ✓'}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ alignSelf: 'stretch', height: 50 }}
              contentContainerStyle={styles.slidScroll}
            >
              <MeldGroups melds={me.meldsLaidDown} theme={theme} cardW={26} />
            </ScrollView>
          </View>
        ) : (
          <Text style={[styles.emptyHand, { color: theme.inkSoft }]}>Hand empty.</Text>
        )}
      </Animated.View>

      {/* Lower half of the hand spacer pair (weight 1 against HAND_DROP above).
          Landscape: a fixed 14 so the hand's bottom padding matches the players' top. */}
      {!isLandscape ? <View style={{ flex: 1 }} /> : null}
      </View>

      {/* Footer: round-end navigation if scoring/over; else Slide or Lay Down.
          The button lives in a constant-height slot, so whether or not a button
          is showing the footer never changes height — nothing above it shifts. */}
      {!isLandscape ? (
      <View style={[styles.footer, { paddingBottom: insets.bottom + FOOTER_BOTTOM_PAD }]}>
        <View style={styles.footerSlot}>
          {actionButton}
        </View>
      </View>
      ) : null}

      {resultOpen && (state.phase === 'scoring' || state.phase === 'gameOver') ? (
        <ResultOverlay
          state={state}
          theme={theme}
          insets={insets}
          onDismiss={() => setResultOpen(false)}
        />
      ) : null}

      {showScores ? (
        <ScoresOverlay
          state={state}
          theme={theme}
          onClose={() => setShowScores(false)}
          onHistory={() => { setShowScores(false); setShowHistory(true); }}
        />
      ) : null}

      {showHistory ? (
        <HistoryOverlay history={game.history} theme={theme} onClose={() => setShowHistory(false)} />
      ) : null}

      {showRounds ? (
        <RoundsOverlay state={state} theme={theme} onClose={() => setShowRounds(false)} />
      ) : null}

      {pendingDiscard != null ? (
        <ConfirmDiscardOverlay
          theme={theme}
          onLayDownFirst={() => setPendingDiscard(null)}
          onDiscardAnyway={() => { const id = pendingDiscard; setPendingDiscard(null); game.discard(id); }}
        />
      ) : null}

      <MenuOverlay visible={menuOpen} onClose={() => setMenuOpen(false)} onNewGame={() => game.newGame()} onReplayIntro={onReplayIntro} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16 },
  content: { flex: 1, gap: 9 },
  contentLs: { justifyContent: 'space-between', paddingBottom: 14 },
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
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  wordmark: { fontFamily: 'Outfit_900Black', fontSize: 24, letterSpacing: -0.5 },

  menuBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  burger: { width: 20, height: 14, justifyContent: 'space-between', alignItems: 'flex-end' },
  burgerBar: { height: 2, borderRadius: 2, width: '100%' },
  burgerBarMid: { height: 2, borderRadius: 2, width: 13 }, // middle line shorter on the left; right edges align

  // Round bar (compact)
  roundBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, marginTop: 8,
  },
  wildChip: {
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 13, paddingVertical: 4,
    borderWidth: 2, borderRadius: 10, minWidth: 56,
    backgroundColor: alpha(ACCENT, 8),
  },
  wildLabel: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.4, textTransform: 'uppercase' },
  wildRank: { fontFamily: 'Outfit_900Black', fontSize: 22, lineHeight: 24, marginTop: 1 },
  wildChipLs: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 2, borderRadius: 9, backgroundColor: alpha(ACCENT, 8) },
  wildLabelLs: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase' },
  wildRankLs: { fontFamily: 'Outfit_900Black', fontSize: 18, lineHeight: 20 },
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
  // Double/Triple points notice row, centered between header and round box.
  bonusRow: { alignItems: 'center', justifyContent: 'center', paddingTop: 2, paddingBottom: 4 },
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
  oppRow: { flexDirection: 'row', gap: 8, zIndex: 11 },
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
    flex: 1, borderWidth: 2, borderRadius: 12,
    paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 6,
  },
  oppName: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  oppNameBand: {
    alignSelf: 'stretch', marginTop: -8, marginHorizontal: -6, paddingVertical: 4,
    borderTopLeftRadius: 10, borderTopRightRadius: 10, alignItems: 'center',
  },
  oppMid: { height: 26, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  oppStatus: { fontFamily: 'Outfit_700Bold', fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  oppDiscard: {
    width: '100%', minHeight: 70, borderWidth: 1, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', padding: 4,
  },
  oppDash: { fontFamily: 'Outfit_600SemiBold', fontSize: 16 },

  // Dealer "D" chip: black-fill circle, crimson D. Marks the current dealer.
  dealerBadge: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dealerBadgeText: { fontFamily: 'Outfit_900Black', fontSize: 13, lineHeight: 15 },
  dealerBadgeOpp: { position: 'absolute', top: -8, right: -8, zIndex: 6 }, // overlaps panel corner
  dealerBadgeMsg: { position: 'absolute', top: -11, right: 10 }, // upper-right of the message bubble

  // Laid-down melds (shown above the hand after a slide).
  meldGroup: { flexDirection: 'row', borderWidth: 1, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 6, alignItems: 'center' },
  laidTray: { alignSelf: 'stretch', flex: 1, flexDirection: 'row', alignItems: 'center' },
  laidScroll: { alignItems: 'center', gap: 8, paddingRight: 6 },
  laidRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' },
  laidMeta: { marginLeft: 8, alignItems: 'flex-end', justifyContent: 'center' },
  laidOk: { fontFamily: 'Outfit_700Bold', fontSize: 12, letterSpacing: 0.04 * 12 },
  laidHint: { fontFamily: 'Outfit_400Regular', fontSize: 11, marginTop: 1 },
  slidMelds: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  slidCaption: { fontFamily: 'Outfit_700Bold', fontSize: 14, letterSpacing: 0.04 * 14 },
  slidScroll: { alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 10, paddingHorizontal: 4 },

  // Table row + center play area (stock + discard). Frame removed.
  tableRow: { flexDirection: 'row', alignItems: 'center', zIndex: 10 },
  sideCol: { width: SIDE_SEAT_W, justifyContent: 'center' },
  tableCenter: { flex: 1, justifyContent: 'center' },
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

  footer: { justifyContent: 'center', zIndex: 20 },
  footerSlot: { height: 56, justifyContent: 'center' },
  slideBtn: { borderRadius: 16, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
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
  resultBtn: { borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  resultBtnText: { fontFamily: 'Outfit_700Bold', fontSize: 15, textAlign: 'center' },
  resultHint: { fontFamily: 'Outfit_400Regular', fontSize: 12, textAlign: 'center', marginTop: 18 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  resultBtnHalf: { flex: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  historyScroll: { maxHeight: 320, marginTop: 4 },
  historyGame: { borderTopWidth: 1, paddingVertical: 10 },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  historyDate: { fontFamily: 'Outfit_400Regular', fontSize: 12 },
  historyWinner: { fontFamily: 'Outfit_700Bold', fontSize: 14, maxWidth: 180 },
  historyScores: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  historyScore: { fontFamily: 'Outfit_600SemiBold', fontSize: 13 },
  historyEmpty: { fontFamily: 'Outfit_600SemiBold', fontSize: 15, lineHeight: 22, textAlign: 'center', paddingVertical: 24 },
  roundsScroll: { maxHeight: 300, marginTop: 6 },
  roundRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 10, marginBottom: 4 },
  roundIdx: { fontFamily: 'Outfit_700Bold', fontSize: 15, width: 24, textAlign: 'center' },
  roundWildChip: { width: 30, height: 30, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  roundWildText: { fontFamily: 'Outfit_900Black', fontSize: 14 },
  roundDeal: { flex: 1, fontFamily: 'Outfit_400Regular', fontSize: 13 },
  roundMult: { fontFamily: 'Outfit_700Bold', fontSize: 13, width: 34, textAlign: 'right' },
  roundStatus: { fontFamily: 'Outfit_700Bold', fontSize: 12, width: 32, textAlign: 'right' },
});
