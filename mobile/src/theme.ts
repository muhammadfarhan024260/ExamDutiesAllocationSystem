// NAVCORP design system, translated for React Native.
// Source of truth: docs/design-system/navcorp-reference/navcorp.css
// Copy this file to mobile/src/theme.ts. Every colour, radius and font in the app comes from here.
// House rules: navy on white and one cool grey family, flat surfaces, small radii,
// motion only on press, bundled fonts only (nothing is fetched at run time).

export const colors = {
  navy: '#000055',       // the brand colour and the forward action
  navy2: '#15157E',      // pressed and hover state of navy
  navyInk: '#00002B',    // headings below the page title
  bg: '#F2F3F8',         // screen background
  bg2: '#E7E9F2',        // pressed rows, selected list items
  surface: '#FFFFFF',    // cards, forms, inputs
  line: '#D5D8E6',       // 1px borders and dividers
  ink: '#101230',        // body text
  muted: '#575C78',      // secondary text, captions, labels
  danger: '#A12622',     // caution actions only (see DESIGN.md for the two allowed extensions)
  ring: 'rgba(0, 0, 85, 0.24)', // focus ring
  inputBorder: '#B3B8D1',
  inputBorderHover: '#7E84AD',
  placeholder: '#8186A3',
  onNavy: '#FFFFFF',
  onNavyMuted: '#B0B5DE', // secondary text on navy surfaces
} as const;

export const radius = { sm: 6, md: 8, lg: 12 } as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

// Fonts are bundled. Geist and Big Shoulders Display must be loaded with expo-font from .ttf files:
// the .woff2 files in navcorp-reference are for the web and do not load on a phone.
export const fonts = {
  display: 'BigShouldersDisplay_800ExtraBold', // page titles, big numbers, brand name
  sans: 'Geist_400Regular',
  sansMedium: 'Geist_500Medium',
  sansSemiBold: 'Geist_600SemiBold',
  sansBold: 'Geist_700Bold',
} as const;

export const type = {
  // page title: display face, uppercase, navy
  title: { fontFamily: fonts.display, fontSize: 38, lineHeight: 38, letterSpacing: 0.4, textTransform: 'uppercase' as const, color: colors.navy },
  h2: { fontFamily: fonts.sansSemiBold, fontSize: 24, lineHeight: 30, color: colors.navyInk },
  // h3 carries a 4px navy bar on its left edge (draw it in the component)
  h3: { fontFamily: fonts.sansSemiBold, fontSize: 19, lineHeight: 26, color: colors.navyInk },
  body: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 24, color: colors.ink },
  label: { fontFamily: fonts.sansSemiBold, fontSize: 14, lineHeight: 20, color: colors.ink },
  caption: { fontFamily: fonts.sans, fontSize: 13.5, lineHeight: 19, color: colors.muted },
  metric: { fontFamily: fonts.display, fontSize: 42, lineHeight: 44, color: colors.navy },
} as const;

// Chart series: navy first, then lighter and darker steps of the same family.
export const chartColors = ['#000055', '#4B55B8', '#8D94D4', '#5F6B7A', '#B9BDDD', '#2A2D52'] as const;

export const control = {
  minHeight: 48,       // touch targets are at least 48 points
  borderWidth: 1.5,
} as const;

export const theme = { colors, radius, spacing, fonts, type, chartColors, control } as const;
export type Theme = typeof theme;
