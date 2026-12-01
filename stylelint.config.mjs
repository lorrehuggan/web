/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  reportNeedlessDisables: true,
  reportInvalidScopeDisables: true,
  rules: {
    // CSS Modules support
    'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global', 'local'] }],
    'property-no-unknown': [true, { ignoreProperties: ['composes'] }],
    // Class names are written in kebab-case or camelCase (Vite exposes both as camelCase)
    'selector-class-pattern': [
      '^[a-z][a-zA-Z0-9]*(-[a-z0-9]+)*$',
      { message: 'Use kebab-case or camelCase class names' },
    ],
    // Font family names keep their real casing (e.g. Roboto, SFMono-Regular)
    'value-keyword-case': ['lower', { ignoreProperties: ['font-family', /^--font-/] }],
    'declaration-no-important': [true, { severity: 'warning' }],
  },
  overrides: [
    {
      files: ['src/styles.css'],
      // The reduced-motion reset legitimately needs !important
      rules: { 'declaration-no-important': null },
    },
  ],
  ignoreFiles: ['dist/**', '.output/**', 'playwright-report/**', 'test-results/**'],
}
