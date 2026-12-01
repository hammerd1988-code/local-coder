import * as React from 'react';
import Editor, { OnMount } from '@monaco-editor/react';
import { bionicRanges, formatWithPrettier, pluginOn, usePlugins } from '../lib/plugins';

type MonacoEditor = Parameters<OnMount>[0];
type Monaco = Parameters<OnMount>[1];

interface CodeEditorProps {
  selectedFileId: number | null;
  theme: string;
  applyRequest?: { code: string; nonce: number } | null;
}

interface FileData {
  id: number;
  path: string;
  content: string;
  language: string;
}

export default function CodeEditor({ selectedFileId, theme, applyRequest }: CodeEditorProps) {
  const [file, setFile] = React.useState<FileData | null>(null);
  const [content, setContent] = React.useState('');
  const plugins = usePlugins();
  const editorRef = React.useRef<MonacoEditor | null>(null);
  const monacoRef = React.useRef<Monaco | null>(null);
  const [mounted, setMounted] = React.useState(0);
  const [status, setStatus] = React.useState<string | null>(null);

  // Editor actions are registered once on mount; refs let them read the latest state.
  const pluginsRef = React.useRef(plugins);
  pluginsRef.current = plugins;
  const fileRef = React.useRef(file);
  fileRef.current = file;

  const eslint = pluginOn(plugins, 'eslint');
  const bionic = pluginOn(plugins, 'bionic-reading');

  // ESLint: lint the buffer shortly after typing stops and show results as squiggles.
  React.useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;
    if (!eslint || !file) {
      monaco.editor.setModelMarkers(model, 'eslint', []);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch('/api/plugins/eslint/lint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: model.getValue(), path: file.path, level: eslint.config.level }),
          signal: ctrl.signal,
        });
        if (!r.ok) return;
        const { messages } = await r.json();
        if (model.isDisposed()) return;
        monaco.editor.setModelMarkers(
          model,
          'eslint',
          (messages as any[]).map((m) => ({
            startLineNumber: m.line,
            startColumn: m.column,
            endLineNumber: m.endLine,
            endColumn: m.endColumn,
            message: m.ruleId ? `${m.message} (eslint ${m.ruleId})` : m.message,
            severity: m.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
            source: 'eslint',
          })),
        );
      } catch {
        /* aborted or server unavailable */
      }
    }, 400);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [content, file?.path, eslint?.enabled, eslint?.config.level, mounted]);

  // Bionic reading: bold the first part of each word.
  const bionicDecorations = React.useRef<ReturnType<MonacoEditor['createDecorationsCollection']> | null>(null);
  React.useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    if (!bionicDecorations.current) bionicDecorations.current = editor.createDecorationsCollection();
    if (!bionic) {
      bionicDecorations.current.clear();
      return;
    }
    const decorations = [];
    const lines = Math.min(model.getLineCount(), 5000);
    for (let ln = 1; ln <= lines; ln++) {
      for (const r of bionicRanges(model.getLineContent(ln), bionic.config.fixation)) {
        decorations.push({
          range: { startLineNumber: ln, startColumn: r.startColumn, endLineNumber: ln, endColumn: r.endColumn },
          options: { inlineClassName: 'bionic-fixation' },
        });
      }
    }
    bionicDecorations.current.set(decorations);
  }, [content, bionic?.enabled, bionic?.config.fixation, mounted]);

  async function formatDocument(): Promise<void> {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const p = pluginOn(pluginsRef.current, 'prettier');
    const f = fileRef.current;
    if (!editor || !model || !p || !f) return;
    try {
      const before = model.getValue();
      const formatted = await formatWithPrettier(before, f.language, f.path, p.config);
      if (formatted === null) {
        flash(`Prettier: no formatter for ${f.language}`);
        return;
      }
      if (formatted === before || model.getValue() !== before) return;
      editor.pushUndoStop();
      editor.executeEdits('prettier', [{ range: model.getFullModelRange(), text: formatted }]);
      editor.pushUndoStop();
      flash('Formatted with Prettier');
    } catch (error) {
      flash(`Prettier: ${String((error as Error).message).split('\n')[0]}`);
    }
  }

  function flash(message: string) {
    setStatus(message);
    window.setTimeout(() => setStatus((s) => (s === message ? null : s)), 3000);
  }

  React.useEffect(() => {
    if (selectedFileId) {
      loadFile(selectedFileId);
    } else {
      setFile(null);
      setContent('');
    }
  }, [selectedFileId]);

  // Code applied from the chat panel replaces the open file's content
  React.useEffect(() => {
    if (applyRequest && file) {
      setContent(applyRequest.code);
      saveFile(applyRequest.code);
    }
  }, [applyRequest?.nonce]);

  async function loadFile(id: number) {
    try {
      const response = await fetch(`/api/files/${id}`);
      const data = await response.json();
      setFile(data);
      setContent(data.content);
    } catch (error) {
      console.error('Error loading file:', error);
    }
  }

  async function saveFile(newContent: string) {
    if (!file) return;

    try {
      await fetch(`/api/files/${file.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: newContent,
          language: file.language
        })
      });
      // Lets the live preview reload immediately instead of waiting for its poll
      window.dispatchEvent(new Event('files-changed'));
    } catch (error) {
      console.error('Error saving file:', error);
    }
  }

  function handleEditorChange(value: string | undefined) {
    const newContent = value || '';
    setContent(newContent);
    saveFile(newContent);
  }

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    bionicDecorations.current = null;
    setMounted((n) => n + 1);

    editor.addAction({
      id: 'plugins.prettier.format',
      label: 'Format Document (Prettier)',
      keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
      run: () => formatDocument(),
    });
    // Files autosave on every change, so Ctrl+S only formats (and keeps the browser's save dialog away).
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const p = pluginOn(pluginsRef.current, 'prettier');
      if (p && p.config.formatOnSave !== false) void formatDocument();
    });

    // Define custom cyberpunk theme
    monaco.editor.defineTheme('cyberpunk', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '00ff9f', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff00ff', fontStyle: 'bold' },
        { token: 'string', foreground: '00ffff' },
        { token: 'number', foreground: 'ff00ff' },
        { token: 'type', foreground: 'ffff00' },
        { token: 'function', foreground: 'ff0080' },
        { token: 'variable', foreground: '00ffff' },
        { token: 'identifier', foreground: '00ccff' },
      ],
      colors: {
        'editor.background': '#0a0e27',
        'editor.foreground': '#00ffff',
        'editor.lineHighlightBackground': '#1a1a3e',
        'editorCursor.foreground': '#ff00ff',
        'editor.selectionBackground': '#ff00ff40',
        'editor.inactiveSelectionBackground': '#ff00ff20',
        'editorLineNumber.foreground': '#00ff9f',
        'editorLineNumber.activeForeground': '#ff00ff',
        'editorIndentGuide.background': '#00ffff20',
        'editorIndentGuide.activeBackground': '#00ffff40',
      }
    });
  };

  if (!file) {
    return (
      <div className="h-full flex items-center justify-center bg-gradient-to-br from-gray-950 to-gray-900">
        <div className="text-center">
          <div className="text-cyan-400 text-lg font-mono mb-2">{'>'} Select a file to edit</div>
          <div className="text-purple-400/60 text-sm font-mono">No file loaded</div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full relative">
      {status && (
        <div className="absolute bottom-2 right-4 z-10 px-3 py-1 text-xs font-mono rounded border border-cyan-500/40 bg-gray-950/90 text-cyan-300">
          {status}
        </div>
      )}
      <Editor
        height="100%"
        language={file.language}
        value={content}
        onChange={handleEditorChange}
        onMount={handleEditorDidMount}
        theme={theme}
        options={{
          minimap: { enabled: Boolean(pluginOn(plugins, 'minimap')) },
          wordWrap: pluginOn(plugins, 'word-wrap') ? 'on' : 'off',
          stickyScroll: { enabled: Boolean(pluginOn(plugins, 'sticky-scroll')) },
          bracketPairColorization: { enabled: Boolean(pluginOn(plugins, 'bracket-pair-colorizer')) },
          guides: { bracketPairs: Boolean(pluginOn(plugins, 'bracket-pair-colorizer')) },
          linkedEditing: Boolean(pluginOn(plugins, 'auto-rename-tag')),
          formatOnPaste: false,
          fontSize: 14,
          lineNumbers: 'on',
          scrollBeyondLastLine: false,
          automaticLayout: true,
          fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
          fontLigatures: true,
        }}
      />
    </div>
  );
}
