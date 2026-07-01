// File: components/SplashFlash.js
//
// SLIDE — startup flash.
// Plays once on launch (and on demand from Settings ▸ About ▸ Replay intro):
//   1. "SL DE" sits static, a gap held open where the I belongs.
//   2. The red I slides down from the top and settles into the gap.
//   3. The whole wordmark pulses.
//   4. It swirls (two full turns), shrinking and travelling up to the top-left,
//      where it lands on the home wordmark's spot as the overlay fades out —
//      so it reads as the logo "becoming" the small logo at the top of the game.
// Calls onDone() when the overlay has fully faded, so the parent can unmount it.

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSequence,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';

// ---- Tuning knobs ----------------------------------------------------------
const SPLASH_FONT = 64;          // big logo size
const HOME_FONT = 24;            // matches styles.wordmark in TableScreen
const HOME_LEFT = 16;            // root paddingHorizontal in TableScreen
const HOME_TOP = 16;             // root paddingTop(8) + header paddingVertical(8)
const LAND_DX = 0;               // fine-tune landing X (px) if it's off
const LAND_DY = 0;               // fine-tune landing Y (px) if it's off

// Timeline (ms)
const I_DELAY = 350,  I_DUR = 920;
const PULSE_DELAY = 1420;
const SWIRL_DELAY = 2300, SWIRL_DUR = 950;
const FADE_DELAY = 2550, FADE_DUR = 800;

const EASE_DROP = Easing.bezier(0.34, 1.32, 0.5, 1);   // overshoot + settle
const EASE_SWIRL = Easing.bezier(0.5, 0.05, 0.3, 1);   // wind up, ease out

export default function SplashFlash({ onDone }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();

  const startY = -(winH / 2 + 60); // start just above the screen
  const iY = useSharedValue(startY);
  const iOp = useSharedValue(0);
  const pulse = useSharedValue(1);
  const rot = useSharedValue(0);
  const scl = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const overlayOp = useSharedValue(1);

  // Measure the big wordmark once so we can land its scaled copy exactly on the
  // home logo's left edge.
  const [logoW, setLogoW] = useState(0);
  const onLogoLayout = (e) => {
    const w = e.nativeEvent.layout.width;
    if (w && !logoW) setLogoW(w);
  };

  // Measure the width of "SL" so the absolute red I can sit exactly in the gap.
  const [slW, setSlW] = useState(0);

  useEffect(() => {
    if (!logoW) return;
    const finalScale = HOME_FONT / SPLASH_FONT;
    const scaledW = logoW * finalScale;
    const targetCenterX = HOME_LEFT + scaledW / 2 + LAND_DX;
    const targetCenterY = insets.top + HOME_TOP + HOME_FONT * 0.6 + LAND_DY;
    const dx = targetCenterX - winW / 2;
    const dy = targetCenterY - winH / 2;

    iOp.value = withDelay(I_DELAY, withTiming(1, { duration: 280 }));
    iY.value = withDelay(I_DELAY, withTiming(0, { duration: I_DUR, easing: EASE_DROP }));

    pulse.value = withDelay(
      PULSE_DELAY,
      withSequence(
        withTiming(1.14, { duration: 200 }),
        withTiming(0.99, { duration: 200 }),
        withTiming(1.06, { duration: 160 }),
        withTiming(1.0, { duration: 160 }),
      ),
    );

    rot.value = withDelay(SWIRL_DELAY, withTiming(720, { duration: SWIRL_DUR, easing: EASE_SWIRL }));
    scl.value = withDelay(SWIRL_DELAY, withTiming(finalScale, { duration: SWIRL_DUR, easing: EASE_SWIRL }));
    tx.value = withDelay(SWIRL_DELAY, withTiming(dx, { duration: SWIRL_DUR, easing: EASE_SWIRL }));
    ty.value = withDelay(SWIRL_DELAY, withTiming(dy, { duration: SWIRL_DUR, easing: EASE_SWIRL }));

    overlayOp.value = withDelay(
      FADE_DELAY,
      withTiming(0, { duration: FADE_DUR }, (finished) => {
        if (finished && onDone) runOnJS(onDone)();
      }),
    );
  }, [logoW]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOp.value }));
  const swirlStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scl.value },
      { rotate: rot.value + 'deg' },
    ],
  }));
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const iStyle = useAnimatedStyle(() => ({ opacity: iOp.value, transform: [{ translateY: iY.value }] }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: theme.paper }, overlayStyle]}
    >
      <Animated.View style={swirlStyle}>
        <Animated.View style={pulseStyle}>
          <View style={styles.wordWrap} onLayout={onLogoLayout}>
            {/* The real wordmark — exact kerning + baseline. The I here is
                transparent; it only holds the gap open. The visible red I is
                the absolutely-positioned animated one below, which drops into
                this exact slot, so it can't land off-baseline. */}
            <Text style={[styles.word, { color: theme.ink }]}>
              SL<Text style={{ color: 'transparent' }}>I</Text>DE
            </Text>

            {/* Hidden: measures where the I begins (width of "SL"). */}
            <Text
              style={[styles.word, styles.measure]}
              onLayout={(e) => setSlW(e.nativeEvent.layout.width)}
            >
              SL
            </Text>

            {/* Animated red I — placed in the I slot, slides down into place. */}
            <Animated.Text
              style={[styles.word, styles.dropI, { color: theme.accent, left: slW }, iStyle]}
            >
              I
            </Animated.Text>
          </View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  wordWrap: { position: 'relative' },
  word: {
    fontFamily: 'Outfit_900Black',
    fontSize: SPLASH_FONT,
    letterSpacing: -0.5,
  },
  measure: { position: 'absolute', top: 0, left: 0, opacity: 0 },
  dropI: { position: 'absolute', top: 0 },
});
