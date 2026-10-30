import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/shared/ipc.ts', 'src/main/ipc.ts', 'src/preload/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' }
  },
  { rules: { '@typescript-eslint/no-explicit-any': 'warn' } }
)
