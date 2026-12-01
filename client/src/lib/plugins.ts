import * as React from 'react';

export type PluginField =
  | { key: string; label: string; type: 'boolean' }
  | { key: string; label: string; type: 'number'; min: number; max: number }
  | { key: string; label: string; type: 'select'; options: string[] };

export interface Plugin {
  id: number;
  name: string;
  title: string;
  description: string;
  fields: PluginField[];
  enabled: boolean;
  config: Record<string, any>;
}

export const PLUGINS_CHANGED = 'plugins-changed';

/** Live plugin list. Refetches whenever the Plugins panel changes something. */
export function usePlugins(): Plugin[] {
  const [plugins, setPlugins] = React.useState<Plugin[]>([]);
  React.useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/plugins')
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => alive && Array.isArray(d) && setPlugins(d))
        .catch(() => {});
    load();
    window.addEventListener(PLUGINS_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(PLUGINS_CHANGED, load);
    };
  }, []);
  return plugins;
}

export function pluginOn(plugins: Plugin[], name: string): Plugin | undefined {
  return plugins.find((p) => p.name === name && p.enabled);
}

// ---- Prettier -------------------------------------------------------------

const PRETTIER_PARSERS: Record<string, string> = {
  javascript: 'babel',
  typescript: 'typescript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  markdown: 'markdown',
  yaml: 'yaml',
};

export function prettierParserFor(language: string, path: string): string | null {
  if (/\.vue$/i.test(path)) return 'vue';
  return PRETTIER_PARSERS[language] ?? null;
}

/** Format with Prettier in the browser. Plugins load on first use so they stay out of the main bundle. */
export async function formatWithPrettier(
  code: string,
  language: string,
  path: string,
  config: Record<string, any>,
): Promise<string | null> {
  const parser = prettierParserFor(language, path);
  if (!parser) return null;
  const [prettier, babel, estree, typescript, postcss, html, markdown, yaml] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
    import('prettier/plugins/typescript'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/html'),
    import('prettier/plugins/markdown'),
    import('prettier/plugins/yaml'),
  ]);
  return prettier.format(code, {
    parser,
    filepath: path,
    plugins: [babel, estree, typescript, postcss, html, markdown, yaml],
    tabWidth: config.tabWidth ?? 2,
    printWidth: config.printWidth ?? 100,
    singleQuote: config.singleQuote ?? true,
    semi: config.semi ?? true,
  });
}

// ---- Bionic reading -------------------------------------------------------

const FIXATION: Record<string, number> = { light: 0.3, medium: 0.5, strong: 0.7 };

/**
 * Ranges to bold for bionic reading: the first part of every word of 2+ letters.
 * Columns are 1-based like Monaco's.
 */
export function bionicRanges(
  line: string,
  fixation: string,
): { startColumn: number; endColumn: number }[] {
  const ratio = FIXATION[fixation] ?? FIXATION.medium;
  const out: { startColumn: number; endColumn: number }[] = [];
  // Split camelCase and snake_case so each part gets its own anchor
  const re = /[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const word = m[0];
    if (word.length < 2 || /^[0-9]+$/.test(word)) continue;
    const n = Math.max(1, Math.ceil(word.length * ratio));
    out.push({ startColumn: m.index + 1, endColumn: m.index + 1 + n });
  }
  return out;
}
