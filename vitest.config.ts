import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    // Enable global test APIs (describe, it, expect, etc.)
    globals: true,

    // Simulate browser environment
    environment: 'jsdom',

    // Setup files to run before tests
    setupFiles: ['./src/tests/setup.ts'],

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      reportsDirectory: './coverage',
      exclude: [
        'node_modules/',
        'src/tests/',
        'dist/',
        '*.config.ts',
        '*.config.js',
        '**/*.d.ts',
        'public/',
        'scripts/',
      ],
      // Ratchet, not the 80% target: the tree currently covers ~41% of lines
      // (page-level logic and DOM code are the bulk of it). These floors stop
      // regressions; raise them as coverage improves. `npm run test:coverage`
      // is what CI runs.
      thresholds: {
        lines: 39,
        functions: 45,
        branches: 32,
        statements: 38,
      },
    },

    // Include/exclude patterns
    include: ['src/**/*.{test,spec}.{js,ts}'],
    exclude: ['node_modules', 'dist', '.idea', '.git', '.cache'],

    // Test timeout
    testTimeout: 10000,

    // Watch options
    watch: false,
  },

  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
