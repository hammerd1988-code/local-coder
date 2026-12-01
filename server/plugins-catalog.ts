import { db } from './db.js';

export type PluginField =
  | { key: string; label: string; type: 'boolean' }
  | { key: string; label: string; type: 'number'; min: number; max: number }
  | { key: string; label: string; type: 'select'; options: string[] };

export interface PluginDefinition {
  name: string;
  title: string;
  description: string;
  defaultEnabled: boolean;
  defaultConfig: Record<string, unknown>;
  fields: PluginField[];
}

/**
 * Built-in editor plugins. The client implements each one by name
 * (client/src/lib/plugins.ts); this list is the source of truth for what
 * exists, its defaults, and which settings the panel lets you edit.
 */
export const PLUGIN_CATALOG: PluginDefinition[] = [
  {
    name: 'prettier',
    title: 'Prettier',
    description: 'Formats JS, TS, CSS, HTML, JSON, Markdown and YAML. Ctrl+S or Shift+Alt+F.',
    defaultEnabled: true,
    defaultConfig: { formatOnSave: true, tabWidth: 2, printWidth: 100, singleQuote: true, semi: true },
    fields: [
      { key: 'formatOnSave', label: 'Format on Ctrl+S', type: 'boolean' },
      { key: 'tabWidth', label: 'Tab width', type: 'number', min: 1, max: 8 },
      { key: 'printWidth', label: 'Print width', type: 'number', min: 40, max: 200 },
      { key: 'singleQuote', label: 'Single quotes', type: 'boolean' },
      { key: 'semi', label: 'Semicolons', type: 'boolean' },
    ],
  },
  {
    name: 'eslint',
    title: 'ESLint',
    description: 'Underlines problems in JavaScript and TypeScript as you type.',
    defaultEnabled: true,
    defaultConfig: { level: 'recommended' },
    fields: [{ key: 'level', label: 'Rules', type: 'select', options: ['recommended', 'all-warnings'] }],
  },
  {
    name: 'bracket-pair-colorizer',
    title: 'Bracket Pair Colorizer',
    description: 'Colors matching brackets and draws guides between them.',
    defaultEnabled: true,
    defaultConfig: {},
    fields: [],
  },
  {
    name: 'auto-rename-tag',
    title: 'Auto Rename Tag',
    description: 'Renaming an HTML opening tag renames its closing tag, and back.',
    defaultEnabled: true,
    defaultConfig: {},
    fields: [],
  },
  {
    name: 'bionic-reading',
    title: 'Bionic Reading',
    description: 'Bolds the first part of every word so code is faster to scan.',
    defaultEnabled: false,
    defaultConfig: { fixation: 'medium' },
    fields: [{ key: 'fixation', label: 'Bold amount', type: 'select', options: ['light', 'medium', 'strong'] }],
  },
  {
    name: 'minimap',
    title: 'Minimap',
    description: 'Shows a zoomed-out view of the file beside the scrollbar.',
    defaultEnabled: false,
    defaultConfig: {},
    fields: [],
  },
  {
    name: 'sticky-scroll',
    title: 'Sticky Scroll',
    description: 'Pins the current function and class headers to the top while scrolling.',
    defaultEnabled: false,
    defaultConfig: {},
    fields: [],
  },
  {
    name: 'word-wrap',
    title: 'Word Wrap',
    description: 'Wraps long lines at the editor edge.',
    defaultEnabled: false,
    defaultConfig: {},
    fields: [],
  },
];

export function findPlugin(name: string): PluginDefinition | undefined {
  return PLUGIN_CATALOG.find((p) => p.name === name);
}

/** Insert any catalog plugin missing from the table. Existing rows keep the user's choices. */
export async function seedPlugins(): Promise<void> {
  const existing = new Set(
    (await db.selectFrom('plugins').select('name').execute()).map((r) => r.name),
  );
  const now = Math.floor(Date.now() / 1000);
  for (const p of PLUGIN_CATALOG) {
    if (existing.has(p.name)) continue;
    await db
      .insertInto('plugins')
      .values({
        name: p.name,
        enabled: p.defaultEnabled ? 1 : 0,
        config: JSON.stringify(p.defaultConfig),
        created_at: now,
        updated_at: now,
      })
      .execute();
  }
}

/** Keep only known keys with values of the declared type; fall back to defaults. */
export function sanitizeConfig(def: PluginDefinition, input: unknown): Record<string, unknown> {
  const src = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...def.defaultConfig };
  for (const f of def.fields) {
    const v = src[f.key];
    if (f.type === 'boolean' && typeof v === 'boolean') out[f.key] = v;
    if (f.type === 'number' && typeof v === 'number' && Number.isFinite(v)) {
      out[f.key] = Math.min(f.max, Math.max(f.min, Math.round(v)));
    }
    if (f.type === 'select' && typeof v === 'string' && f.options.includes(v)) out[f.key] = v;
  }
  return out;
}
