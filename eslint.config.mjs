import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-plugin-prettier/recommended';

/*
 * Remote transport layering: app -> handlers / middleware -> oauth -> services -> clients.
 * Each layer may import only the layers to its right, so the direction stays one way.
 */
const HTTP_APP = { group: ['@/http/app'], message: 'Only the HTTP entry point composes the app.' };
const HTTP_HANDLERS = {
  group: ['@/http/*.handler'],
  message: 'Handlers sit above this layer; import downward only.',
};
const HTTP_MIDDLEWARE = {
  group: ['@/http/middleware/*'],
  message: 'Middleware sits above this layer; import downward only.',
};
const HTTP_OAUTH = {
  group: ['@/http/oauth/*'],
  message: 'The OAuth layer sits above this layer; import downward only.',
};
const HTTP_ANY = {
  group: ['@/http/*', '@/http/**'],
  message: 'Shared code must not depend on the remote transport.',
};

function restrictImports(files, patterns) {
  return { files, rules: { 'no-restricted-imports': ['error', { patterns }] } };
}

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    rules: {
      'prettier/prettier': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    // View code uses browser globals (window/document).
    files: ['ui/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  restrictImports(['src/**/*.ts'], [HTTP_ANY]),
  // The blocks below replace the rule above for the remote transport's own files.
  { files: ['src/http-server.ts', 'src/http/app.ts'], rules: { 'no-restricted-imports': 'off' } },
  restrictImports(['src/http/*.handler.ts'], [HTTP_APP, HTTP_MIDDLEWARE]),
  restrictImports(['src/http/middleware/**/*.ts'], [HTTP_APP, HTTP_HANDLERS]),
  restrictImports(['src/http/oauth/**/*.ts'], [HTTP_APP, HTTP_HANDLERS, HTTP_MIDDLEWARE]),
  restrictImports(
    ['src/http/services/**/*.ts', 'src/http/http.constants.ts'],
    [HTTP_APP, HTTP_HANDLERS, HTTP_MIDDLEWARE, HTTP_OAUTH],
  ),
  { ignores: ['dist', 'public', 'node_modules', '*.config.ts', '*.config.mjs'] },
);
