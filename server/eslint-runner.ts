import { Linter } from 'eslint';
import js from '@eslint/js';
import globals from 'globals';
import tsParser from '@typescript-eslint/parser';

export interface LintMessage {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  severity: 'error' | 'warning';
  message: string;
  ruleId: string | null;
}

const linter = new Linter({ configType: 'flat' });

const JS_EXT = /\.(c|m)?jsx?$/i;
const TS_EXT = /\.(c|m)?tsx?$/i;

export function isLintable(filePath: string): boolean {
  return JS_EXT.test(filePath) || TS_EXT.test(filePath);
}

/** Lint one file in memory with eslint:recommended. No config files are read from disk. */
export function lintSource(code: string, filePath: string, level: string): LintMessage[] {
  if (!isLintable(filePath)) return [];
  const isTs = TS_EXT.test(filePath);
  const jsx = /x$/i.test(filePath);

  const rules: Linter.RulesRecord = { ...js.configs.recommended.rules };
  if (isTs) {
    // Type names and declaration-only identifiers trip these core rules; TypeScript itself covers them.
    rules['no-undef'] = 'off';
    rules['no-unused-vars'] = 'off';
    rules['no-redeclare'] = 'off';
  }
  if (level === 'all-warnings') {
    for (const k of Object.keys(rules)) if (rules[k] !== 'off') rules[k] = 'warn';
  }

  const config: Linter.Config[] = [
    {
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        globals: { ...globals.browser, ...globals.node },
        parserOptions: { ecmaFeatures: { jsx } },
        ...(isTs ? { parser: tsParser as Linter.Parser } : {}),
      },
      rules,
    },
  ];

  const name = filePath.replace(/\\/g, '/').split('/').pop() || 'file.js';
  return linter.verify(code, config, { filename: name }).map((m) => ({
    line: m.line || 1,
    column: m.column || 1,
    endLine: m.endLine || m.line || 1,
    endColumn: m.endColumn || (m.column || 1) + 1,
    severity: m.severity === 2 ? 'error' : 'warning',
    message: m.message,
    ruleId: m.ruleId,
  }));
}
