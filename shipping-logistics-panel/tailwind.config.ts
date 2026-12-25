import type { Config } from 'tailwindcss';
import { colors, typography, spacing, radius, shadows } from '@trustlon/design-system/tokens';

export default {
  // The shared design-system components carry their own classes (input heights, focus rings).
  content: ['./src/**/*.{ts,tsx}', '../shared/design-system/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors,
      fontFamily: typography.fontFamily,
      spacing,
      borderRadius: radius,
      boxShadow: shadows,
    },
  },
  plugins: [],
} satisfies Config;
