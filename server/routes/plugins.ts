import { Router } from 'express';
import { db } from '../db.js';
import { PLUGIN_CATALOG, findPlugin, sanitizeConfig, seedPlugins } from '../plugins-catalog.js';
import { lintSource } from '../eslint-runner.js';

const router = Router();

let seeded: Promise<void> | null = null;
function ensureSeeded(): Promise<void> {
  if (!seeded) {
    seeded = seedPlugins().catch((err) => {
      seeded = null;
      throw err;
    });
  }
  return seeded;
}

function parseConfig(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

// Get all built-in plugins with their saved state, in catalog order
router.get('/', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db.selectFrom('plugins').selectAll().execute();
    const byName = new Map(rows.map((r) => [r.name, r]));

    const plugins = PLUGIN_CATALOG.flatMap((def) => {
      const row = byName.get(def.name);
      if (!row) return [];
      return [{
        id: row.id,
        name: def.name,
        title: def.title,
        description: def.description,
        fields: def.fields,
        enabled: Boolean(row.enabled),
        config: sanitizeConfig(def, parseConfig(row.config)),
      }];
    });

    res.json(plugins);
  } catch (error) {
    console.error('Error fetching plugins:', error);
    res.status(500).json({ error: 'Failed to fetch plugins' });
  }
});

// Lint a buffer with ESLint (used by the editor while the eslint plugin is on)
router.post('/eslint/lint', (req, res) => {
  const { code, path, level } = req.body ?? {};
  if (typeof code !== 'string' || typeof path !== 'string') {
    res.status(400).json({ error: 'code and path are required' });
    return;
  }
  try {
    res.json({ messages: lintSource(code, path, typeof level === 'string' ? level : 'recommended') });
  } catch (error) {
    console.error('Error running ESLint:', error);
    res.status(500).json({ error: 'ESLint failed' });
  }
});

// Toggle plugin enabled status
router.put('/:id/toggle', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const plugin = await db.selectFrom('plugins').selectAll().where('id', '=', id).executeTakeFirst();

    if (!plugin) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }

    const newEnabled = plugin.enabled === 1 ? 0 : 1;
    await db
      .updateTable('plugins')
      .set({ enabled: newEnabled, updated_at: Math.floor(Date.now() / 1000) })
      .where('id', '=', id)
      .execute();

    res.json({ enabled: Boolean(newEnabled) });
  } catch (error) {
    console.error('Error toggling plugin:', error);
    res.status(500).json({ error: 'Failed to toggle plugin' });
  }
});

// Update plugin config (unknown keys and wrong types are dropped)
router.put('/:id/config', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const plugin = await db.selectFrom('plugins').selectAll().where('id', '=', id).executeTakeFirst();
    const def = plugin && findPlugin(plugin.name);
    if (!plugin || !def) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }

    const config = sanitizeConfig(def, { ...parseConfig(plugin.config), ...(req.body?.config ?? {}) });
    await db
      .updateTable('plugins')
      .set({ config: JSON.stringify(config), updated_at: Math.floor(Date.now() / 1000) })
      .where('id', '=', id)
      .execute();

    res.json({ config });
  } catch (error) {
    console.error('Error updating plugin config:', error);
    res.status(500).json({ error: 'Failed to update plugin config' });
  }
});

export default router;
