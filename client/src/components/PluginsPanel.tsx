import * as React from "react";
import { Switch } from "./ui/switch";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { PLUGINS_CHANGED, type Plugin, type PluginField } from "../lib/plugins";

export default function PluginsPanel() {
  const [plugins, setPlugins] = React.useState<Plugin[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<number | null>(null);

  React.useEffect(() => {
    loadPlugins();
  }, []);

  async function loadPlugins() {
    try {
      const response = await fetch("/api/plugins");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setPlugins(await response.json());
      setError(null);
    } catch (err) {
      console.error("Error loading plugins:", err);
      setError("Could not load plugins");
    } finally {
      setLoading(false);
    }
  }

  async function togglePlugin(id: number) {
    try {
      const response = await fetch(`/api/plugins/${id}/toggle`, { method: "PUT" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { enabled } = await response.json();
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled } : p)));
      window.dispatchEvent(new Event(PLUGINS_CHANGED));
    } catch (err) {
      console.error("Error toggling plugin:", err);
    }
  }

  async function updateConfig(id: number, patch: Record<string, unknown>) {
    setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, config: { ...p.config, ...patch } } : p)));
    try {
      const response = await fetch(`/api/plugins/${id}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: patch }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { config } = await response.json();
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, config } : p)));
      window.dispatchEvent(new Event(PLUGINS_CHANGED));
    } catch (err) {
      console.error("Error updating plugin config:", err);
      loadPlugins();
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full bg-black/40">
        <div className="text-cyan-400 animate-pulse">Loading plugins...</div>
      </div>
    );
  }

  const enabledCount = plugins.filter((p) => p.enabled).length;

  return (
    <div className="h-full flex flex-col bg-black/40 backdrop-blur-xs border-l border-cyan-500/30">
      <div className="p-4 border-b border-cyan-500/30 flex items-baseline justify-between">
        <h2 className="text-lg font-bold bg-gradient-to-r from-cyan-400 to-purple-400 bg-clip-text text-transparent">
          PLUGINS
        </h2>
        <span className="text-xs font-mono text-purple-400/80">
          {enabledCount}/{plugins.length} ON
        </span>
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-3">
        {error && <div className="text-sm font-mono text-red-400">{error}</div>}
        {plugins.map((plugin) => (
          <Card
            key={plugin.id}
            className="p-4 bg-gray-950/80 border-cyan-500/30 hover:border-cyan-400/50 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <Label className="text-cyan-300 font-mono uppercase text-sm">{plugin.title}</Label>
                <p className="text-xs text-purple-400 mt-1">{plugin.description}</p>
                {plugin.fields.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOpen(open === plugin.id ? null : plugin.id)}
                    className="mt-2 text-xs font-mono text-cyan-500 hover:text-cyan-300"
                  >
                    {open === plugin.id ? "- settings" : "+ settings"}
                  </button>
                )}
              </div>
              <Switch
                checked={plugin.enabled}
                onCheckedChange={() => togglePlugin(plugin.id)}
                aria-label={`Enable ${plugin.title}`}
                className="data-[state=checked]:bg-cyan-500"
              />
            </div>

            {open === plugin.id && (
              <div className="mt-3 pt-3 border-t border-cyan-500/20 space-y-2">
                {plugin.fields.map((field) => (
                  <FieldInput
                    key={field.key}
                    field={field}
                    value={plugin.config[field.key]}
                    onChange={(v) => updateConfig(plugin.id, { [field.key]: v })}
                  />
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: PluginField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const id = `plugin-field-${field.key}`;
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="text-xs font-mono text-cyan-200/80">
        {field.label}
      </label>
      {field.type === "boolean" && (
        <Switch
          id={id}
          checked={Boolean(value)}
          onCheckedChange={(v) => onChange(v)}
          className="data-[state=checked]:bg-cyan-500"
        />
      )}
      {field.type === "number" && (
        <input
          id={id}
          type="number"
          min={field.min}
          max={field.max}
          value={typeof value === "number" ? value : ""}
          onChange={(e) => e.target.value !== "" && onChange(Number(e.target.value))}
          className="w-20 px-2 py-1 text-xs font-mono bg-black/60 border border-cyan-500/40 rounded text-cyan-200"
        />
      )}
      {field.type === "select" && (
        <select
          id={id}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          className="px-2 py-1 text-xs font-mono bg-black/60 border border-cyan-500/40 rounded text-cyan-200"
        >
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
