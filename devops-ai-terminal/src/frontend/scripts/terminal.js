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
  // Split workspace state.

  let splitSessionIds = [];
  let splitDirection = 'vertical';
  let splitRatio = 0.5;
  let maximizedSessionId = null;
  let pendingSplit = null;
  let dividerPointer = null;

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

  const splitControls =
  document.createElement('div');

splitControls.className =
  'terminal-split-controls';

function createLayoutButton(
  label,
  title,
  handler
) {

  const button =
    document.createElement('button');

  button.type = 'button';

  button.className =
    'terminal-layout-button';

  button.textContent = label;

  button.title = title;

  button.setAttribute(
    'aria-label',
    title
  );

  button.addEventListener(
    'click',
    handler
  );

  return button;

}

const verticalSplitButton =
  createLayoutButton(
    '◫',
    'Split side by side',
    () => splitTerminal('vertical')
  );

const horizontalSplitButton =
  createLayoutButton(
    '⬒',
    'Split top and bottom',
    () => splitTerminal('horizontal')
  );

const maximizeButton =
  createLayoutButton(
    '⛶',
    'Maximize or restore terminal',
    toggleMaximize
  );

const unsplitButton =
  createLayoutButton(
    '▣',
    'Return to single terminal view',
    () => {

      splitSessionIds = [];

      maximizedSessionId = null;

      applyTerminalLayout();

    }
  );

splitControls.append(
  verticalSplitButton,
  horizontalSplitButton,
  maximizeButton,
  unsplitButton
);

toolbar.appendChild(splitControls);

  const viewport =
    document.createElement('div');

  viewport.className =
    'terminal-session-viewport';

  const splitDivider =
  document.createElement('div');

splitDivider.className =
  'terminal-split-divider';

splitDivider.hidden = true;

splitDivider.tabIndex = 0;

splitDivider.setAttribute(
  'role',
  'separator'
);

splitDivider.setAttribute(
  'aria-label',
  'Resize terminal split'
);

viewport.appendChild(splitDivider);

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

    const visible =
  getVisibleSessionIds().length;

statusBar.textContent = active
  ? `${active.name} · ${visible} visible · ${label} · ${running} running`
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

    // Synchronize active terminal when the user
// focuses a visible split pane.

function activateFromPane() {

  if (
    disposed ||
    session.closing ||
    session.container.hidden ||
    activeSessionId === session.id
  ) {
    return;
  }

  selectSession(
    session.id,
    false
  );

}

container.addEventListener(
  'pointerdown',
  activateFromPane
);

container.addEventListener(
  'focusin',
  activateFromPane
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
// SPLIT TERMINAL LAYOUT ENGINE
// ==========================================

function getVisibleSessionIds() {

  if (
    maximizedSessionId &&
    sessions.has(maximizedSessionId)
  ) {

    return [maximizedSessionId];

  }

  const validSplits =
    splitSessionIds.filter(
      id => sessions.has(id)
    );

  if (validSplits.length === 2) {

    return validSplits;

  }

  return sessions.has(activeSessionId)
    ? [activeSessionId]
    : [];

}

function applyTerminalLayout() {

  splitSessionIds =
    splitSessionIds.filter(
      id => sessions.has(id)
    );

  if (splitSessionIds.length < 2) {

    splitSessionIds = [];

    maximizedSessionId = null;

  }

  const visibleIds =
    getVisibleSessionIds();

  const isSplit =
    visibleIds.length === 2;

  viewport.classList.toggle(
    'is-split',
    isSplit
  );

  viewport.classList.toggle(
    'split-vertical',
    isSplit &&
    splitDirection === 'vertical'
  );

  viewport.classList.toggle(
    'split-horizontal',
    isSplit &&
    splitDirection === 'horizontal'
  );

  viewport.style.setProperty(
    '--split-ratio',
    `${splitRatio * 100}%`
  );

  for (const session of sessions.values()) {

    const position =
      visibleIds.indexOf(session.id);

    session.container.hidden =
      position === -1;

    session.container.classList.toggle(
      'split-first',
      isSplit && position === 0
    );

    session.container.classList.toggle(
      'split-second',
      isSplit && position === 1
    );

    session.container.classList.toggle(
      'is-focused-terminal',
      session.id === activeSessionId
    );

  }

  splitDivider.hidden = !isSplit;

  splitDivider.setAttribute(
    'aria-orientation',
    splitDirection
  );

  splitDivider.setAttribute(
    'aria-valuemin',
    '20'
  );

  splitDivider.setAttribute(
    'aria-valuemax',
    '80'
  );

  splitDivider.setAttribute(
    'aria-valuenow',
    String(Math.round(splitRatio * 100))
  );

  verticalSplitButton.disabled =
    creating ||
    selecting ||
    !activeSessionId;

  horizontalSplitButton.disabled =
    creating ||
    selecting ||
    !activeSessionId;

  maximizeButton.disabled =
    splitSessionIds.length !== 2;

  unsplitButton.disabled =
    splitSessionIds.length !== 2;

  maximizeButton.title =
    maximizedSessionId
      ? 'Restore split terminals'
      : 'Maximize active terminal';

  maximizeButton.setAttribute(
    'aria-label',
    maximizeButton.title
  );

  maximizeButton.setAttribute(
    'aria-pressed',
    String(Boolean(maximizedSessionId))
  );

  renderTabs();

  updateStatus();

  scheduleTerminalResize();

}

async function splitTerminal(direction) {

  if (
    disposed ||
    creating ||
    selecting ||
    !sessions.has(activeSessionId)
  ) {
    return;
  }

  // Change orientation without creating
  // unnecessary additional shell processes.

  if (splitSessionIds.length === 2) {

    splitDirection = direction;

    maximizedSessionId = null;

    splitRatio = 0.5;

    applyTerminalLayout();

    return;

  }

  const sourceId = activeSessionId;

  pendingSplit = {
    sourceId,
    direction
  };

  await createSession();

  pendingSplit = null;

}

function toggleMaximize() {

  if (
    splitSessionIds.length !== 2 ||
    !activeSessionId
  ) {
    return;
  }

  maximizedSessionId =
    maximizedSessionId
      ? null
      : activeSessionId;

  applyTerminalLayout();

  const active =
    sessions.get(activeSessionId);

  requestAnimationFrame(() => {

    if (
      !disposed &&
      activeSessionId === active?.id
    ) {

      active.term.focus();

    }

  });

}

// ==========================================
// SPLIT DIVIDER INTERACTION
// ==========================================

function updateSplitRatio(value) {

  splitRatio = Math.max(
    0.2,
    Math.min(value, 0.8)
  );

  viewport.style.setProperty(
    '--split-ratio',
    `${splitRatio * 100}%`
  );

  splitDivider.setAttribute(
    'aria-valuenow',
    String(Math.round(splitRatio * 100))
  );

  scheduleTerminalResize();

}

splitDivider.addEventListener(
  'pointerdown',
  event => {

    if (
      event.button !== 0 ||
      dividerPointer !== null
    ) {
      return;
    }

    event.preventDefault();

    dividerPointer = event.pointerId;

    splitDivider.setPointerCapture(
      event.pointerId
    );

    viewport.classList.add(
      'split-resizing'
    );

  }
);

splitDivider.addEventListener(
  'pointermove',
  event => {

    if (
      event.pointerId !== dividerPointer
    ) {
      return;
    }

    const bounds =
      viewport.getBoundingClientRect();

    const vertical =
      splitDirection === 'vertical';

    const size = vertical
      ? bounds.width
      : bounds.height;

    if (size <= 0) return;

    const position = vertical
      ? event.clientX - bounds.left
      : event.clientY - bounds.top;

    updateSplitRatio(
      position / size
    );

  }
);

function finishSplitResize(event) {

  if (
    event.pointerId !== dividerPointer
  ) {
    return;
  }

  dividerPointer = null;

  viewport.classList.remove(
    'split-resizing'
  );

  if (
    splitDivider.hasPointerCapture(
      event.pointerId
    )
  ) {

    splitDivider.releasePointerCapture(
      event.pointerId
    );

  }

  scheduleTerminalResize();

}

splitDivider.addEventListener(
  'pointerup',
  finishSplitResize
);

splitDivider.addEventListener(
  'pointercancel',
  finishSplitResize
);

splitDivider.addEventListener(
  'lostpointercapture',
  finishSplitResize
);

splitDivider.addEventListener(
  'dblclick',
  () => updateSplitRatio(0.5)
);

splitDivider.addEventListener(
  'keydown',
  event => {

    const vertical =
      splitDirection === 'vertical';

    const decrease = vertical
      ? 'ArrowLeft'
      : 'ArrowUp';

    const increase = vertical
      ? 'ArrowRight'
      : 'ArrowDown';

    if (
      event.key !== decrease &&
      event.key !== increase
    ) {
      return;
    }

    event.preventDefault();

    const step =
      event.shiftKey ? 0.1 : 0.025;

    updateSplitRatio(
      splitRatio +
      (
        event.key === decrease
          ? -step
          : step
      )
    );

  }
);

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

  // Selecting a terminal outside the split
  // returns to normal single-terminal mode.

  if (
    splitSessionIds.length === 2 &&
    !splitSessionIds.includes(activeSessionId)
  ) {

    splitSessionIds = [];

    maximizedSessionId = null;

  }

  // Switching tabs while maximized displays
  // the newly selected terminal.

  if (maximizedSessionId) {

    maximizedSessionId = activeSessionId;

  }

  applyTerminalLayout();

  const active =
    sessions.get(activeSessionId);

  if (focus && active) {

    requestAnimationFrame(() => {

      if (
        !disposed &&
        activeSessionId === active.id &&
        !active.container.hidden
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

if (
  pendingSplit &&
  sessions.has(pendingSplit.sourceId)
) {

  splitSessionIds = [
    pendingSplit.sourceId,
    metadata.id
  ];

  splitDirection =
    pendingSplit.direction;

  splitRatio = 0.5;

  maximizedSessionId = null;

}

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

      verticalSplitButton.disabled =
  !activeSessionId;

horizontalSplitButton.disabled =
  !activeSessionId;

    }

  }

  // ==========================================
  // 9. SWITCH TERMINAL SESSION
  // ==========================================

  async function selectSession(
  id,
  focus = true
) {

  if (
    disposed ||
    selecting ||
    !sessions.has(id) ||
    sessions.get(id).closing
  ) {
    return;
  }

  if (id === activeSessionId) {

    if (focus) {

      sessions.get(id).term.focus();

    }

    return;

  }

  selecting = true;

  try {

    unwrap(
      await bridge.selectSession(id)
    );

    activateView(id, focus);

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

      for (const id of getVisibleSessionIds()) {

        const session = sessions.get(id);

        if (!session) continue;

        const container =
          session.container;

        if (
          container.hidden ||
          container.clientWidth < 50 ||
          container.clientHeight < 50
        ) {
          continue;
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