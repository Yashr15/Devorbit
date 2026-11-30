(() => {
  'use strict';

  // ==========================================
  // 1. TERMINAL WORKSPACE INITIALIZATION
  // ==========================================

  const bridge = window.devorbitTerminal;

  const terminalPane =
    document.getElementById('terminal-pane');

  if (!bridge || !terminalPane) {

    console.error(
      '[DevOrbit] Terminal workspace unavailable.'
    );

    return;
  }

  const sessions = new Map();

  const subscriptions = [];

  let activeSessionId = null;
  let resizeFrame = null;
  let creating = false;
  let selecting = false;
  let disposed = false;

  // ==========================================
  // 2. CREATE WORKSPACE ELEMENTS
  // ==========================================

  terminalPane.classList.add(
    'multi-terminal-pane'
  );

  const toolbar =
    document.createElement('div');

  toolbar.className = 'terminal-tab-toolbar';

  const tabList =
    document.createElement('div');

  tabList.className = 'terminal-tab-list';

  tabList.setAttribute(
    'role',
    'tablist'
  );

  tabList.setAttribute(
    'aria-label',
    'Terminal sessions'
  );

  const addButton =
    document.createElement('button');

  addButton.type = 'button';

  addButton.className =
    'terminal-add-button';

  addButton.textContent = '+';

  addButton.title = 'New terminal';

  addButton.setAttribute(
    'aria-label',
    'Create new terminal'
  );

  toolbar.append(
    tabList,
    addButton
  );

  const viewport =
    document.createElement('div');

  viewport.className =
    'terminal-session-viewport';

  const statusBar =
    document.createElement('div');

  statusBar.className =
    'terminal-session-status';

  statusBar.setAttribute(
    'role',
    'status'
  );

  const emptyState =
    document.createElement('div');

  emptyState.className =
    'terminal-empty-state';

  const emptyTitle =
    document.createElement('h3');

  emptyTitle.textContent =
    'No open terminals';

  const emptyDescription =
    document.createElement('p');

  emptyDescription.textContent =
    'Create a terminal to start working.';

  const emptyButton =
    document.createElement('button');

  emptyButton.type = 'button';

  emptyButton.className =
    'terminal-empty-button';

  emptyButton.textContent =
    'New terminal';

  emptyState.append(
    emptyTitle,
    emptyDescription,
    emptyButton
  );

  viewport.appendChild(emptyState);

  terminalPane.replaceChildren(
    toolbar,
    viewport,
    statusBar
  );

  // ==========================================
  // 3. IPC RESPONSE VALIDATION
  // ==========================================

  function unwrap(response) {

    if (!response?.success) {

      throw new Error(
        response?.error ||
        'Terminal operation failed.'
      );

    }

    return response.data;

  }

  function showError(error) {

    statusBar.textContent =
      error?.message ||
      String(error);

    statusBar.dataset.error = 'true';

    console.error(
      '[DevOrbit] Terminal operation failed:',
      error
    );

  }

  // ==========================================
  // 4. WORKSPACE STATUS
  // ==========================================

  function updateStatus() {

    const count = sessions.size;

    const active =
      sessions.get(activeSessionId);

    const running = Array.from(
      sessions.values()
    ).filter(
      session => session.status === 'running'
    ).length;

    statusBar.dataset.error = 'false';

    const label =
      count === 1
        ? '1 terminal'
        : `${count} terminals`;

    statusBar.textContent = active
      ? `${active.name} · ${active.status} · ${label} · ${running} running`
      : `${label} · ${running} running`;

    emptyState.hidden = count > 0;

    addButton.disabled = creating;

    emptyButton.disabled = creating;

  }

  // ==========================================
  // 5. CREATE XTERM INSTANCE
  // ==========================================

  function createTerminalView(metadata) {

    if (
      !metadata?.id ||
      sessions.has(metadata.id)
    ) {
      return sessions.get(metadata?.id);
    }

    const container =
      document.createElement('div');

    container.className =
      'terminal-session-view';

    container.id =
      `terminal-view-${metadata.id}`;

    container.setAttribute(
      'role',
      'tabpanel'
    );

    container.setAttribute(
      'aria-labelledby',
      `terminal-tab-${metadata.id}`
    );

    container.hidden = true;

    viewport.appendChild(container);

    const term = new window.Terminal({

      cursorBlink: true,

      fontSize: 13,

      fontFamily:
        'Menlo, Monaco, "Courier New", monospace',

      scrollback: 5000,

      convertEol: false,

      allowProposedApi: false,

      disableStdin:
        metadata.status !== 'running',

      theme: {

        background: '#0f111a',

        foreground: '#c0caf5',

        cursor: '#7aa2f7',

        selectionBackground: '#364a82'

      }

    });

    const fitAddon =
      new window.FitAddon.FitAddon();

    term.loadAddon(fitAddon);

    term.open(container);

    const session = {

      ...metadata,

      term,

      fitAddon,

      container,

      lastCols: 0,

      lastRows: 0,

      closing: false,

      inputSubscription: null

    };

    sessions.set(
      session.id,
      session
    );

    // Input is always routed by session ID.
    // Never send input to an unrelated terminal.

    session.inputSubscription =
      term.onData(data => {

        if (
          disposed ||
          session.closing ||
          session.status !== 'running'
        ) {
          return;
        }

        // Preserve large pasted inputs while
        // respecting the backend IPC limit.

        let chunk = '';

        for (const character of data) {

          if (
            chunk.length +
            character.length > 10000
          ) {

            bridge.sendInput(
              session.id,
              chunk
            );

            chunk = '';

          }

          chunk += character;

        }

        if (chunk) {

          bridge.sendInput(
            session.id,
            chunk
          );

        }

      });

    renderTabs();

    updateStatus();

    return session;

  }

  // ==========================================
  // 6. TERMINAL TAB RENDERING
  // ==========================================

  function renderTabs() {

    tabList.replaceChildren();

    for (const session of sessions.values()) {

      const active =
        session.id === activeSessionId;

      const tab =
        document.createElement('div');

      tab.className = 'terminal-tab';

      tab.classList.toggle(
        'is-active',
        active
      );

      tab.classList.toggle(
        'is-exited',
        session.status === 'exited'
      );

      tab.classList.toggle(
        'is-closing',
        session.closing
      );

      const selectButton =
        document.createElement('button');

      selectButton.type = 'button';

      selectButton.className =
        'terminal-tab-select';

      selectButton.id =
        `terminal-tab-${session.id}`;

      selectButton.setAttribute(
        'role',
        'tab'
      );

      selectButton.setAttribute(
        'aria-selected',
        String(active)
      );

      selectButton.setAttribute(
        'aria-controls',
        session.container.id
      );

      selectButton.tabIndex =
        active ? 0 : -1;

      selectButton.disabled =
        session.closing;

      selectButton.title =
        `${session.name} — ${session.status}`;

      const icon =
        document.createElement('span');

      icon.className =
        'terminal-tab-icon';

      icon.textContent = '>_';

      icon.setAttribute(
        'aria-hidden',
        'true'
      );

      const name =
        document.createElement('span');

      name.className =
        'terminal-tab-name';

      name.textContent = session.name;

      selectButton.append(
        icon,
        name
      );

      selectButton.addEventListener(
        'click',
        () => {

          // Avoid rebuilding an already active tab.
          if (session.id === activeSessionId) {
            return;
          }

          selectSession(session.id);

        }
      );

      selectButton.addEventListener(
        'dblclick',
        event => {

          event.preventDefault();
          event.stopPropagation();

          renameSession(session.id);

        }
      );

      selectButton.addEventListener(
        'keydown',
        event => {

          if (event.key === 'F2') {

            event.preventDefault();

            renameSession(session.id);

          }

        }
      );

      const closeButton =
        document.createElement('button');

      closeButton.type = 'button';

      closeButton.className =
        'terminal-tab-close';

      closeButton.textContent = '×';

      closeButton.title =
        `Close ${session.name}`;

      closeButton.setAttribute(
        'aria-label',
        `Close ${session.name}`
      );

      closeButton.disabled =
        session.closing;

      closeButton.addEventListener(
        'click',
        () => {

          closeSession(session.id);

        }
      );

      tab.append(
        selectButton,
        closeButton
      );

      tabList.appendChild(tab);

    }

  }

  // ==========================================
  // 7. ACTIVATE TERMINAL VIEW
  // ==========================================

  function activateView(
    sessionId,
    focus = false
  ) {

    activeSessionId =
      sessions.has(sessionId)
        ? sessionId
        : null;

    for (const session of sessions.values()) {

      session.container.hidden =
        session.id !== activeSessionId;

    }

    renderTabs();

    updateStatus();

    scheduleTerminalResize();

    const active =
      sessions.get(activeSessionId);

    if (focus && active) {

      requestAnimationFrame(() => {

        if (
          !disposed &&
          activeSessionId === active.id
        ) {

          active.term.focus();

        }

      });

    }

  }

  // ==========================================
  // 8. CREATE NEW TERMINAL
  // ==========================================

  async function createSession() {

    if (creating || disposed) return;

    creating = true;

    updateStatus();

    try {

      const metadata = unwrap(
        await bridge.createSession()
      );

      createTerminalView(metadata);

      activateView(
        metadata.id,
        true
      );

    } catch (error) {

      showError(error);

    } finally {

      creating = false;

      addButton.disabled = false;

      emptyButton.disabled = false;

    }

  }

  // ==========================================
  // 9. SWITCH TERMINAL SESSION
  // ==========================================

  async function selectSession(id) {

    if (
      disposed ||
      selecting ||
      !sessions.has(id)
    ) {
      return;
    }

    selecting = true;

    try {

      unwrap(
        await bridge.selectSession(id)
      );

      activateView(id, true);

    } catch (error) {

      showError(error);

    } finally {

      selecting = false;

    }

  }

  // ==========================================
  // 10. RENAME TERMINAL SESSION
  // ==========================================

function renameSession(id) {

  const session = sessions.get(id);

  if (
    !session ||
    session.closing ||
    disposed
  ) {
    return;
  }

  const tabButton =
    document.getElementById(
      `terminal-tab-${id}`
    );

  if (!tabButton || tabButton.hidden) {
    return;
  }

  const input =
    document.createElement('input');

  input.type = 'text';

  input.className =
    'terminal-rename-input';

  input.value = session.name;

  input.maxLength = 80;

  input.autocomplete = 'off';

  input.spellcheck = false;

  input.setAttribute(
    'aria-label',
    'Terminal name'
  );

  tabButton.hidden = true;

  tabButton.after(input);

  let finished = false;

  async function finish(save) {

    if (finished) return;

    finished = true;

    const name = input.value.trim();

    input.remove();

    tabButton.hidden = false;

    if (
      save &&
      name &&
      name !== session.name
    ) {

      try {

        const metadata = unwrap(
          await bridge.renameSession(
            id,
            name
          )
        );

        session.name = metadata.name;

      } catch (error) {

        renderTabs();

        showError(error);

        return;

      }

    }

    renderTabs();

    updateStatus();

    const updatedButton =
      document.getElementById(
        `terminal-tab-${id}`
      );

    updatedButton?.focus();

  }

  input.addEventListener(
    'keydown',
    event => {

      event.stopPropagation();

      if (event.isComposing) {
        return;
      }

      if (event.key === 'Enter') {

        event.preventDefault();

        finish(true);

      } else if (event.key === 'Escape') {

        event.preventDefault();

        finish(false);

      }

    }
  );

  input.addEventListener(
    'click',
    event => {

      event.stopPropagation();

    }
  );

  input.addEventListener(
    'dblclick',
    event => {

      event.stopPropagation();

    }
  );

  input.addEventListener(
    'blur',
    () => {

      finish(true);

    }
  );

  requestAnimationFrame(() => {

    if (!finished && input.isConnected) {

      input.focus();

      input.select();

    }

  });

}

  // ==========================================
  // 11. REMOVE TERMINAL VIEW
  // ==========================================

  function removeTerminalView(id) {

    const session = sessions.get(id);

    if (!session) return;

    session.inputSubscription?.dispose();

    session.term.dispose();

    session.container.remove();

    sessions.delete(id);

    if (activeSessionId === id) {

      activeSessionId = null;

    }

  }

  // ==========================================
  // 12. CLOSE TERMINAL SESSION
  // ==========================================

  async function closeSession(id) {

    const session = sessions.get(id);

    if (
      !session ||
      session.closing ||
      disposed
    ) {
      return;
    }

    // Closing a running terminal may stop
    // servers, builds or other shell jobs.

    if (session.status === 'running') {

      const confirmed = window.confirm(
        `Close ${session.name}?\n\nRunning commands in this terminal may be terminated.`
      );

      if (!confirmed) return;

    }

    session.closing = true;

    session.status = 'closing';

    session.term.options.disableStdin =
      true;

    renderTabs();

    updateStatus();

    try {

      unwrap(
        await bridge.closeSession(id)
      );

      // The backend's onClosed event performs
      // the final removal and session selection.

    } catch (error) {

      if (sessions.has(id)) {

        session.closing = false;

        session.status = 'close-failed';

        session.term.options.disableStdin =
          true;

      }

      renderTabs();

      updateStatus();

      showError(error);

    }

  }

  // ==========================================
  // 13. TERMINAL RESIZE MANAGEMENT
  // ==========================================

  function scheduleTerminalResize() {

    if (disposed) return;

    if (resizeFrame !== null) {

      cancelAnimationFrame(
        resizeFrame
      );

    }

    resizeFrame =
      requestAnimationFrame(() => {

        resizeFrame = null;

        const session =
          sessions.get(activeSessionId);

        if (!session) return;

        const container =
          session.container;

        if (
          container.hidden ||
          container.clientWidth < 50 ||
          container.clientHeight < 50
        ) {
          return;
        }

        try {

          session.fitAddon.fit();

          const cols =
            session.term.cols;

          const rows =
            session.term.rows;

          if (
            session.status === 'running' &&
            cols >= 2 &&
            rows >= 2 &&
            cols <= 500 &&
            rows <= 200 &&
            (
              cols !== session.lastCols ||
              rows !== session.lastRows
            )
          ) {

            bridge.resize(
              session.id,
              cols,
              rows
            );

            session.lastCols = cols;

            session.lastRows = rows;

          }

        } catch (error) {

          console.error(
            '[DevOrbit] Terminal resize failed:',
            error
          );

        }

      });

  }

  const resizeObserver =
    new ResizeObserver(
      scheduleTerminalResize
    );

  resizeObserver.observe(viewport);

  // ==========================================
  // 14. SESSION-SPECIFIC OUTPUT
  // ==========================================

  subscriptions.push(

    bridge.onOutput(payload => {

      const session = sessions.get(
        payload?.sessionId
      );

      if (
        !session ||
        typeof payload.data !== 'string'
      ) {
        return;
      }

      // Hidden terminals continue receiving
      // output and retaining scrollback.

      session.term.write(
        payload.data
      );

    })

  );

  // ==========================================
  // 15. SESSION CREATED EVENT
  // ==========================================

  subscriptions.push(

    bridge.onCreated(metadata => {

      createTerminalView(metadata);

      if (metadata.active) {

        activateView(
          metadata.id
        );

      }

    })

  );

  // ==========================================
  // 16. SESSION SELECTED EVENT
  // ==========================================

  subscriptions.push(

    bridge.onSelected(metadata => {

      activateView(
        metadata.id
      );

    })

  );

  // ==========================================
  // 17. SESSION RENAMED EVENT
  // ==========================================

  subscriptions.push(

    bridge.onRenamed(metadata => {

      const session =
        sessions.get(metadata.id);

      if (!session) return;

      session.name = metadata.name;

      renderTabs();

      updateStatus();

    })

  );

  // ==========================================
  // 18. SESSION CLOSED EVENT
  // ==========================================

  subscriptions.push(

    bridge.onClosed(payload => {

      const wasActive =
        activeSessionId === payload.sessionId;

      removeTerminalView(
        payload.sessionId
      );

      activateView(
        payload.activeSessionId,
        wasActive
      );

    })

  );

  // ==========================================
  // 19. SHELL EXIT EVENT
  // ==========================================

  subscriptions.push(

    bridge.onExit(payload => {

      const session =
        sessions.get(payload.sessionId);

      if (!session) return;

      session.exitCode =
        payload.exitCode;

      session.term.options.disableStdin =
        true;

      if (session.closing) return;

      session.status = 'exited';

      session.term.write(
        `\r\n\r\n[Process exited with code ${payload.exitCode ?? '?'}]\r\n`
      );

      renderTabs();

      updateStatus();

    })

  );

  // ==========================================
  // 20. TERMINAL ERROR EVENT
  // ==========================================

  subscriptions.push(

    bridge.onError(payload => {

      const session =
        sessions.get(payload?.sessionId);

      const prefix = session
        ? `${session.name}: `
        : '';

      showError(
        `${prefix}${payload?.message || 'Terminal error.'}`
      );

    })

  );

  // ==========================================
  // 21. WORKSPACE CONTROLS
  // ==========================================

  addButton.addEventListener(
    'click',
    createSession
  );

  emptyButton.addEventListener(
    'click',
    createSession
  );

  tabList.addEventListener(
    'keydown',
    event => {

      if (
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight'
      ) {
        return;
      }

      if (
        event.target instanceof
        HTMLInputElement
      ) {
        return;
      }

      const available = Array.from(
        sessions.values()
      ).filter(
        session => !session.closing
      );

      if (!available.length) return;

      event.preventDefault();

      const index = available.findIndex(
        session =>
          session.id === activeSessionId
      );

      const direction =
        event.key === 'ArrowRight'
          ? 1
          : -1;

      const nextIndex =
        (
          index +
          direction +
          available.length
        ) % available.length;

      selectSession(
        available[nextIndex].id
      );

    }
  );

  // ==========================================
  // 22. RENDERER CLEANUP
  // ==========================================

  window.addEventListener(
    'pagehide',
    () => {

      disposed = true;

      resizeObserver.disconnect();

      if (resizeFrame !== null) {

        cancelAnimationFrame(
          resizeFrame
        );

      }

      for (const unsubscribe of subscriptions) {

        unsubscribe();

      }

      for (const id of sessions.keys()) {

        removeTerminalView(id);

      }

      // The main process remains responsible
      // for terminating native shell processes.

    },
    { once: true }
  );

  // ==========================================
  // 23. INITIAL TERMINAL SESSION
  // ==========================================

  async function initialize() {

    try {

      const existing = unwrap(
        await bridge.listSessions()
      );

      for (const metadata of existing) {

        createTerminalView(metadata);

      }

      if (existing.length === 0) {

        await createSession();

      } else {

        const active = existing.find(
          session => session.active
        );

        activateView(
          active?.id ||
          existing[0].id,
          true
        );

      }

    } catch (error) {

      showError(error);

    }

  }

  updateStatus();

  initialize();

})();