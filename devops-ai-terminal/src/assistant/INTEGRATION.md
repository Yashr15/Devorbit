# Wiring the assistant into the app (3 small edits)

Configure with environment variables when launching, for example:

    ASSISTANT_PROVIDER=anthropic ASSISTANT_API_KEY=... npm start
    ASSISTANT_PROVIDER=gemini ASSISTANT_MODEL=<model> ASSISTANT_API_KEY=... npm start
    ASSISTANT_PROVIDER=ollama ASSISTANT_MODEL=<a model you pulled> npm start

Environment variables are fine for development. Move the key to the OS
keychain (Electron safeStorage) before you share the app with anyone.

## 1. Main process (src/main/index.js)

    const { explainWithModel, previewPayload } = require('../assistant/explain');

    ipcMain.handle('assistant:preview', () =>
      lastErrorContext ? previewPayload(lastErrorContext) : null);

    ipcMain.handle('assistant:explain', async () => {
      if (!lastErrorContext) return { ok: false, error: 'No failed command yet.' };
      try {
        return { ok: true, explanation: await explainWithModel(lastErrorContext) };
      } catch (err) {
        // Fall back to the offline rules you already have.
        return { ok: false, error: String(err.message || err),
                 fallback: explainer.explain(lastErrorContext) };
      }
    });

## 2. Preload

    explain: () => ipcRenderer.invoke('assistant:explain'),
    preview: () => ipcRenderer.invoke('assistant:preview'),

## 3. Renderer: render with textContent, never innerHTML

    function card(exp) {
      const el = document.createElement('div');
      const add = (label, text) => {
        const h = document.createElement('div'); h.textContent = label;
        const p = document.createElement('div'); p.textContent = text;
        el.append(h, p);
      };
      add('What failed', exp.summary);
      add('Likely cause', exp.likelyCause);
      if (exp.evidence.length) add('Evidence from your terminal', exp.evidence.join('\n'));
      add('Things you can check', exp.nextSteps.join('\n'));
      add('Confidence', exp.confidence);
      return el;
    }

Show an "Explain" button on each failed-command card; call
`window.devopsBridge.explain()` only when the user clicks it.
