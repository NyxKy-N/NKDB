import parser from '@typescript-eslint/parser'
export default [{
  files:['**/*.ts'],
  ignores:['node_modules/**','dist/**','dist-exam/**','src-tauri/target/**'],
  languageOptions:{parser,ecmaVersion:'latest',sourceType:'module'},
  rules:{'no-dupe-else-if':'error','no-duplicate-case':'error','no-unreachable':'error',
    'no-restricted-imports':['error',{paths:['vue','@vue/compiler-dom']}]}
}]
