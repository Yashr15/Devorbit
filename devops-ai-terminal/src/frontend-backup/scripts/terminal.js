
(() => {
  // ==========================================
  // 1. TERMINAL INITIALIZATION
  // ==========================================

  const term = new window.Terminal({
    cursorBlink: true,
    fontSize: 13,
    fontFamily: 'Menlo, Monaco, "Courier New", monospace',
    scrollback: 5000,
    convertEol: false,
    allowProposedApi: false,
    theme: {
      background: '#0f111a',
      foreground: '#c0caf5',
      cursor: '#7aa2f7',
      selectionBackground: '#364a82'
    }
  });

  const fitAddon = new window.FitAddon.FitAddon();
  term.loadAddon(fitAddon);

  const terminalPane = document.getElementById('terminal-pane');

  term.open(terminalPane);
  term.focus();

  // ==========================================
  // 2. TERMINAL RESIZE MANAGEMENT
  // ==========================================

  let resizeFrame = null;
  let lastCols = 0;
  let lastRows = 0;

  function scheduleTerminalResize() {
    if (resizeFrame !== null) {
      cancelAnimationFrame(resizeFrame);
    }

    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;

      const width = terminalPane.clientWidth;
      const height = terminalPane.clientHeight;

      if (width < 50 || height < 50) return;

      try {
        fitAddon.fit();

        const cols = term.cols;
        const rows = term.rows;

        if (
          cols > 0 &&
          rows > 0 &&
          (cols !== lastCols || rows !== lastRows)
        ) {
          lastCols = cols;
          lastRows = rows;

          window.devopsBridge.resize(cols, rows);
        }
      } catch (error) {
        console.error('Terminal resize failed:', error);
      }
    });
  }

  const terminalResizeObserver = new ResizeObserver(() => {
    scheduleTerminalResize();
  });

  terminalResizeObserver.observe(terminalPane);
  scheduleTerminalResize();

  terminalPane.addEventListener('click', () => {
    term.focus();
  });

  // ==========================================
  // 3. TERMINAL INPUT / OUTPUT
  // ==========================================

  window.devopsBridge.onOutput((data) => {
    term.write(data);
  });

  term.onData((data) => {
    window.devopsBridge.sendInput(data);
  });

  window.devopsBridge.notifyReady();

  requestAnimationFrame(() => {
    scheduleTerminalResize();
    term.focus();
  });
})();
