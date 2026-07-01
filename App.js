// File: App.js   (project root)
//
// SLIDE — App root (bare/non-router entry)
// If you use expo-router instead, put these same wrappers in app/_layout.js
// and render <TableScreen /> from app/index.js.

import React, { useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  Outfit_400Regular,
  Outfit_500Medium,
  Outfit_600SemiBold,
  Outfit_700Bold,
  Outfit_800ExtraBold,
  Outfit_900Black,
} from '@expo-google-fonts/outfit';
import { ThemeProvider, THEMES } from './theme/theme';
import TableScreen from './components/TableScreen';
import SplashFlash from './components/SplashFlash';

export default function App() {
  const [fontsLoaded] = useFonts({
    Outfit_400Regular,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
    Outfit_800ExtraBold,
    Outfit_900Black,
  });

  // Startup flash: plays on launch, and again whenever replayIntro() bumps the
  // token (Settings ▸ About ▸ Replay intro). Changing the key remounts the
  // splash so the whole sequence runs from the top.
  const [introOn, setIntroOn] = useState(true);
  const [introToken, setIntroToken] = useState(0);
  const replayIntro = () => {
    setIntroOn(true);
    setIntroToken((t) => t + 1);
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider initialMode="system">
          <StatusBar style="auto" />
          {fontsLoaded ? (
            <View style={{ flex: 1 }}>
              <TableScreen onReplayIntro={replayIntro} />
              {introOn ? (
                <SplashFlash key={introToken} onDone={() => setIntroOn(false)} />
              ) : null}
            </View>
          ) : (
            <View style={{ flex: 1, backgroundColor: THEMES.ivory.paper }} />
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
