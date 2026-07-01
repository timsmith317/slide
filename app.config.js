// File: app.config.js   (project root)
//
// SLIDE — dynamic Expo config with dev / preview / production variants,
// driven by the APP_VARIANT env var (same pattern as thefilterlist and
// wardrobehanger):
//
//   APP_VARIANT=development  ->  app.slidegame.slide.dev      "SLIDE (Dev)"      scheme: slidedev
//   APP_VARIANT=preview      ->  app.slidegame.slide.preview  "SLIDE (Preview)"  scheme: slidepreview
//   (unset) / production     ->  app.slidegame.slide          "SLIDE"            scheme: slide
//
// This file sits alongside app.json. Expo reads app.json first and passes it
// in as `config`, so every template default is preserved — we only override
// the few fields that change per build.

const VARIANT = process.env.APP_VARIANT || 'production';
const IS_DEV = VARIANT === 'development';
const IS_PREVIEW = VARIANT === 'preview';

const BUNDLE_ID = IS_DEV
  ? 'app.slidegame.slide.dev'
  : IS_PREVIEW
  ? 'app.slidegame.slide.preview'
  : 'app.slidegame.slide';

const APP_NAME = IS_DEV ? 'SLIDE (Dev)' : IS_PREVIEW ? 'SLIDE (Preview)' : 'SLIDE';

const SCHEME = IS_DEV ? 'slidedev' : IS_PREVIEW ? 'slidepreview' : 'slide';

export default ({ config }) => ({
  ...config,
  name: APP_NAME,
  scheme: SCHEME,
  ios: {
    ...config.ios,
    bundleIdentifier: BUNDLE_ID,
  },
  android: {
    ...config.android,
    package: BUNDLE_ID,
  },
});