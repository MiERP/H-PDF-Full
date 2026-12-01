/**
 * Strict security pass: the same rules as `eslint.config.mjs`, but the
 * unsafe-DOM rules are errors instead of warnings, and inline disable
 * comments are refused. `npm run security:audit` runs this on top of the
 * normal lint.
 *
 * Known findings live in `eslint-security-baseline.json` (ESLint bulk
 * suppressions): the pass fails on a new one instead of on the backlog.
 * Regenerate after fixing some of them with:
 *
 *   npm run lint:security:baseline
 *
 * Limitation to keep in mind: a bulk suppression counts findings per file
 * and rule, not per line, so swapping one suppressed sink for another in the
 * same file does not trip this pass. It is a ratchet that keeps the backlog
 * from growing, not a proof that every sink is safe — review new `innerHTML`
 * uses in the normal lint output and shrink the baseline when touching those
 * files.
 *
 * Use it with: eslint --config eslint.security.config.mjs .
 */
import base from './eslint.config.mjs';

export default [
  ...base,
  {
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-unsanitized/method': 'error',
      'no-unsanitized/property': 'error',
      'security/detect-eval-with-expression': 'error',
    },
  },
];
