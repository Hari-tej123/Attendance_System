const js = require('@eslint/js');

const names = (list) => Object.fromEntries(list.split(' ').map((n) => [n, 'readonly']));

module.exports = [
  { ignores: ['**/node_modules/**', '**/coverage/**'] },
  js.configs.recommended,
  { rules: { eqeqeq: 'error', 'prefer-const': 'error', 'no-var': 'error' } },
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: names('process console Buffer __dirname setTimeout clearTimeout fetch URL TextDecoder') },
  },
  {
    files: ['**/tests/**/*.js', '**/e2e/**/*.js'],
    languageOptions: { globals: names('performance describe test expect beforeAll beforeEach afterAll afterEach jest document window') },
  },
  {
    files: ['**/frontend/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: names('window document navigator location fetch URLSearchParams FormData setTimeout clearTimeout CustomEvent Intl Blob URL setInterval clearInterval sessionStorage'),
    },
  },
];
