
(() => {
  'use strict';

  const bridge = window.devorbitTerminal;
  const Layout = window.DevOrbitTerminalLayout;
  const Workspaces = window.DevOrbitTerminalWorkspaces;

  const terminalPane =
    document.getElementById('terminal-pane');

  if (
    !bridge ||
    !Layout ||
    !Workspaces ||
    !terminalPane ||
    !window.Terminal ||
    !window.FitAddon?.FitAddon
  ) {
    console.error(
      '[DevOrbit] Terminal workspace unavailable.'
    );

    return;
  }

  const MAX_TERMINALS = 32;
  const MAX_VISIBLE_TERMINALS = 8;
  const MAX_PENDING_OUTPUT = 65536;

  const MIN_PANE_WIDTH = 180;
  const MIN_PANE_HEIGHT = 110;
  const DIVIDER_SIZE = 6;

  const TAB_COLORS = {
    Default: '',
    Blue: '#60a5fa',
    Green: '#4ade80',
    Yellow: '#facc15',
    Orange: '#fb923c',
    Red: '#f87171',
    Purple: '#c084fc',
    Pink: '#f472b6'
  };

  const sessions = new Map();
  const tabs = new Map();
  const dividers = new Map();
  const pendingOutput = new Map();
  const subscriptions = [];

  const workspaces = new Workspaces(Layout, {
    minWidth: MIN_PANE_WIDTH,
    minHeight: MIN_PANE_HEIGHT,
    dividerSize: DIVIDER_SIZE
  });

  let currentWorkspace = workspaces.getActive();

  let tabOrder = currentWorkspace.tabOrder;
  let layout = currentWorkspace.layout;

  let activeSessionId = null;
  let creating = false;
  let selecting = false;
  let disposed = false;
  let resizeFrame = null;
  let draggedId = null;
  let contextMenu = null;
  let renamingId = null;
  let statusError = null;
  let initializationPromise = null;
  let workspaceNotificationPending = false;

  // DOM utilities

  function element(
    tag,
    className,
    text
  ) {
    const node =
      document.createElement(tag);

    if (className) {
      node.className = className;
    }

    if (text !== undefined) {
      node.textContent = text;
    }

    return node;
  }

  function button(
    className,
    text,
    title,
    callback
  ) {
    const node = element(
      'button',
      className,
      text
    );

    node.type = 'button';
    node.title = title;

    node.setAttribute(
      'aria-label',
      title
    );

    node.addEventListener(
      'click',
      callback
    );

    return node;
  }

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
    if (disposed) return;

    statusError =
      error?.message ||
      String(error);

    updateStatus();

    console.error(
      '[DevOrbit] Terminal operation failed:',
      statusError
    );
  }

  function clearError() {
    statusError = null;
  }

  // Workspace elements

  terminalPane.classList.add(
    'multi-terminal-pane'
  );

  const toolbar = element(
    'div',
    'terminal-tab-toolbar'
  );

  const tabList = element(
    'div',
    'terminal-tab-list'
  );

  tabList.setAttribute(
    'role',
    'tablist'
  );

  tabList.setAttribute(
    'aria-label',
    'Terminal sessions'
  );

  const addButton = button(
    'terminal-add-button',
    '+',
    'New terminal',
    () => createSession()
  );

  const layoutControls = element(
    'div',
    'terminal-split-controls'
  );

  const maximizeButton = button(
    'terminal-layout-button',
    '⛶',
    'Maximize terminal',
    () => toggleMaximize(
      activeSessionId
    )
  );

  layoutControls.append(
    maximizeButton
  );

  toolbar.append(
    tabList,
    addButton,
    layoutControls
  );

  const viewport = element(
    'div',
    'terminal-session-viewport'
  );

  viewport.style.position =
    'relative';

  viewport.style.overflow =
    'hidden';

  const statusBar = element(
    'div',
    'terminal-session-status'
  );

  statusBar.setAttribute(
    'role',
    'status'
  );

  const emptyState = element(
    'div',
    'terminal-empty-state'
  );

  const emptyButton = button(
    'terminal-empty-button',
    'New terminal',
    'Create terminal',
    () => createSession()
  );

  emptyState.append(
    element(
      'h3',
      '',
      'No open terminals'
    ),

    element(
      'p',
      '',
      'Create a terminal to start working.'
    ),

    emptyButton
  );

  const dropPreview = element(
    'div',
    'terminal-drop-preview'
  );

  Object.assign(
    dropPreview.style,
    {
      position: 'absolute',
      pointerEvents: 'none',
      background:
        'rgba(96, 165, 250, 0.18)',
      border:
        '1px solid #60a5fa',
      boxSizing: 'border-box',
      zIndex: '30'
    }
  );

  dropPreview.hidden = true;

  viewport.append(
    emptyState,
    dropPreview
  );

  terminalPane.replaceChildren(
    toolbar,
    viewport,
    statusBar
  );

  // Workspace state

  function getVisibleIds() {
    return layout
      .getVisibleIds()
      .filter(id => sessions.has(id));
  }

  function getWorkspaceStatistics() {
    const statistics = new Map();

    function ensure(projectId) {
      if (!statistics.has(projectId)) {
        statistics.set(projectId, {
          projectId,
          total: 0,
          running: 0,
          exited: 0,
          closing: 0,
          unavailable: 0
        });
      }

      return statistics.get(projectId);
    }

    ensure(null);
    ensure(workspaces.getActiveProjectId());

    for (const session of sessions.values()) {
      const projectId =
        workspaces.getOwner(session.id);

      if (projectId === undefined) {
        continue;
      }

      const entry = ensure(projectId);

      entry.total += 1;

      if (session.closing) {
        entry.closing += 1;

      } else if (session.status === 'running') {
        entry.running += 1;

      } else if (session.status === 'exited') {
        entry.exited += 1;

      } else {
        entry.unavailable += 1;
      }
    }

    return {
      activeProjectId:
        workspaces.getActiveProjectId(),

      totalSessions:
        sessions.size,

      workspaces:
        Array.from(statistics.values())
    };
  }

  function notifyWorkspaceChanged() {
    if (
      disposed ||
      workspaceNotificationPending
    ) {
      return;
    }

    workspaceNotificationPending = true;

    queueMicrotask(() => {
      workspaceNotificationPending = false;

      if (disposed) return;

      window.dispatchEvent(
        new CustomEvent(
          'devorbit:terminal-workspaces-changed',
          {
            detail: getWorkspaceStatistics()
          }
        )
      );
    });
  }

  function updateStatus() {
    if (disposed) return;

    notifyWorkspaceChanged();

    const active =
      sessions.get(activeSessionId);

    const running =
      tabOrder.map(id => sessions.get(id)).filter(Boolean)
        .filter(
          session =>
            session.status === 'running'
        ).length;

    const visible =
      getVisibleIds().length;

    statusBar.dataset.error =
      String(Boolean(statusError));

    statusBar.textContent =
      statusError ||

      (
        active

          ? `${active.name} · ${visible} visible · ${tabOrder.length} terminals · ${running} running`

          : `${tabOrder.length} terminals · ${running} running`
      );

    emptyState.hidden =
      tabOrder.length > 0;

    const busy =
      creating || selecting;

    addButton.disabled =
      busy ||
      sessions.size >= MAX_TERMINALS;

    emptyButton.disabled =
      addButton.disabled;

    maximizeButton.disabled =
      busy ||
      !active ||
      layout.collect().length < 2;

    maximizeButton.title =
      layout.maximizedId

        ? 'Restore split terminals'

        : 'Maximize active terminal';

    maximizeButton.setAttribute(
      'aria-label',
      maximizeButton.title
    );

    maximizeButton.setAttribute(
      'aria-pressed',
      String(
        Boolean(layout.maximizedId)
      )
    );
  }

  // Terminal views

  function createTerminalView(metadata) {
    if (
      disposed ||
      !metadata?.id
    ) {
      return null;
    }

    if (sessions.has(metadata.id)) {
      return sessions.get(
        metadata.id
      );
    }

    const container = element(
      'div',
      'terminal-session-view'
    );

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

    Object.assign(
      container.style,
      {
        position: 'absolute',
        width: '100%',
        height: '100%',
        visibility: 'hidden'
      }
    );

    viewport.append(container);

    let term;
    let fitAddon;

    try {
      term = new window.Terminal({
        cursorBlink: true,

        fontSize: 13,

        fontFamily:
          'Menlo, Monaco, Consolas, "Courier New", monospace',

        scrollback: 5000,

        convertEol: false,

        allowProposedApi: false,

        disableStdin:
          metadata.status !== 'running',

        theme: {
          background: '#0f111a',
          foreground: '#c0caf5',
          cursor: '#7aa2f7',
          selectionBackground:
            '#364a82'
        }
      });

      fitAddon =
        new window.FitAddon.FitAddon();

      term.loadAddon(fitAddon);

      term.open(container);

    } catch (error) {
      term?.dispose();
      container.remove();
      throw error;
    }

    container.hidden = true;
    container.style.visibility = '';

    const session = {
      ...metadata,

      term,
      fitAddon,
      container,

      color: '',

      closing: false,

      lastCols: 0,
      lastRows: 0,

      inputSubscription: null
    };

    sessions.set(
      session.id,
      session
    );

    workspaces.register(
      session.id,
      session.projectId ?? null
    );

    session.inputSubscription =
      term.onData(data => {
        if (
          disposed ||
          selecting ||
          !workspaces.belongsToActive(session.id) ||
          session.closing ||
          session.status !== 'running'
        ) {
          return;
        }

        try {
          bridge.sendInput(
            session.id,
            data
          );

        } catch (error) {
          showError(error);
        }
      });

    function activateFromPane() {
      if (
        disposed ||
        session.closing ||
        container.hidden ||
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

    container.addEventListener(
      'dragover',

      event => handlePaneDragOver(
        event,
        session.id
      )
    );

    container.addEventListener(
      'drop',

      event => handlePaneDrop(
        event,
        session.id
      )
    );

    const buffered =
      pendingOutput.get(session.id);

    if (buffered) {
      term.write(buffered);

      pendingOutput.delete(
        session.id
      );
    }

    createTab(session);

    return session;
  }

  // Stable terminal tabs

  function createTab(session) {
    if (tabs.has(session.id)) {
      return;
    }

    const tab = element(
      'div',
      'terminal-tab'
    );

    tab.dataset.sessionId =
      session.id;

    tab.draggable = true;

    const selectButton = button(
      'terminal-tab-select',
      '',
      session.name,

      () => selectSession(
        session.id
      )
    );

    selectButton.id =
      `terminal-tab-${session.id}`;

    selectButton.setAttribute(
      'role',
      'tab'
    );

    selectButton.setAttribute(
      'aria-controls',
      session.container.id
    );

    const icon = element(
      'span',
      'terminal-tab-icon',
      '>_'
    );

    icon.setAttribute(
      'aria-hidden',
      'true'
    );

    const name = element(
      'span',
      'terminal-tab-name',
      session.name
    );

    selectButton.append(
      icon,
      name
    );

    const closeButton = button(
      'terminal-tab-close',
      '×',
      `Close ${session.name}`,

      event => {
        event.stopPropagation();

        closeSession(session.id);
      }
    );

    selectButton.addEventListener(
      'dblclick',

      event => {
        event.preventDefault();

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

    tab.addEventListener(
      'contextmenu',

      event => {
        event.preventDefault();

        openContextMenu(
          session.id,
          event.clientX,
          event.clientY
        );
      }
    );

    tab.addEventListener(
      'dragstart',

      event => {
        if (
          session.closing ||
          creating ||
          selecting ||
          renamingId ||
          event.target.closest(
            'input, .terminal-tab-close'
          )
        ) {
          event.preventDefault();
          return;
        }

        draggedId = session.id;

        event.dataTransfer.effectAllowed =
          'move';

        event.dataTransfer.setData(
          'text/plain',
          session.id
        );

        tab.classList.add(
          'is-dragging'
        );

        closeContextMenu();
      }
    );

    tab.addEventListener(
      'dragend',
      clearDragState
    );

    tab.addEventListener(
      'dragover',

      event => {
        if (
          !draggedId ||
          draggedId === session.id
        ) {
          return;
        }

        event.preventDefault();

        event.dataTransfer.dropEffect =
          'move';

        dropPreview.hidden = true;

        clearTabDropMarkers();

        const bounds =
          tab.getBoundingClientRect();

        const before =
          event.clientX <
          bounds.left +
            bounds.width / 2;

        tab.classList.add(
          before
            ? 'drop-before'
            : 'drop-after'
        );
      }
    );

    tab.addEventListener(
      'dragleave',

      event => {
        if (
          !tab.contains(
            event.relatedTarget
          )
        ) {
          tab.classList.remove(
            'drop-before',
            'drop-after'
          );
        }
      }
    );

    tab.addEventListener(
      'drop',

      event => {
        event.preventDefault();

        const sourceId = draggedId;

        const bounds =
          tab.getBoundingClientRect();

        const before =
          event.clientX <
          bounds.left +
            bounds.width / 2;

        clearDragState();

        if (
          sourceId &&
          sourceId !== session.id
        ) {
          reorderTab(
            sourceId,
            session.id,
            before
          );
        }
      }
    );

    tab.append(
      selectButton,
      closeButton
    );

    tabs.set(
      session.id,

      {
        tab,
        selectButton,
        closeButton,
        name
      }
    );

    tabList.append(tab);
  }

  function updateTabs() {
    for (const [id, view] of tabs) {
      view.tab.hidden =
        !workspaces.belongsToActive(id);
    }

    for (const id of tabOrder) {
      const session =
        sessions.get(id);

      const view = tabs.get(id);

      if (!session || !view) {
        continue;
      }

      const active =
        id === activeSessionId;

      const visible =
        getVisibleIds().includes(id);

      view.tab.classList.toggle(
        'is-active',
        active
      );

      view.tab.classList.toggle(
        'is-visible',
        visible
      );

      view.tab.classList.toggle(
        'is-exited',
        session.status === 'exited'
      );

      view.tab.classList.toggle(
        'is-closing',
        session.closing
      );

      view.tab.draggable =
        !session.closing &&
        renamingId !== id;

      view.selectButton.disabled =
        session.closing;

      view.closeButton.disabled =
        session.closing;

      view.selectButton.tabIndex =
        active ? 0 : -1;

      view.selectButton.setAttribute(
        'aria-selected',
        String(active)
      );

      view.selectButton.title =
        `${session.name} — ${session.status}`;

      view.closeButton.title =
        `Close ${session.name}`;

      view.closeButton.setAttribute(
        'aria-label',
        `Close ${session.name}`
      );

      view.name.textContent =
        session.name;

      view.name.style.color =
        session.color || '';
    }
  }

  function reorderTab(
    sourceId,
    targetId,
    before
  ) {
    if (
      sourceId === targetId ||
      !workspaces.belongsToActive(sourceId) ||
      !workspaces.belongsToActive(targetId) ||
      !sessions.has(sourceId) ||
      !sessions.has(targetId)
    ) {
      return false;
    }

    const sourceIndex =
      tabOrder.indexOf(sourceId);

    if (sourceIndex < 0) {
      return false;
    }

    tabOrder.splice(
      sourceIndex,
      1
    );

    const targetIndex =
      tabOrder.indexOf(targetId);

    tabOrder.splice(
      targetIndex +
        (before ? 0 : 1),

      0,
      sourceId
    );

    for (const id of tabOrder) {
      const view = tabs.get(id);

      if (view) {
        tabList.append(view.tab);
      }
    }

    return true;
  }

  // Drag-and-drop pane layout

  function clearTabDropMarkers() {
    for (const view of tabs.values()) {
      view.tab.classList.remove(
        'drop-before',
        'drop-after'
      );
    }
  }

  function clearDragState() {
    draggedId = null;

    dropPreview.hidden = true;

    clearTabDropMarkers();

    for (const view of tabs.values()) {
      view.tab.classList.remove(
        'is-dragging'
      );
    }
  }

  function getDropSide(
    event,
    container
  ) {
    const bounds =
      container.getBoundingClientRect();

    if (
      bounds.width <= 0 ||
      bounds.height <= 0
    ) {
      return null;
    }

    const x =
      (
        event.clientX -
        bounds.left
      ) / bounds.width;

    const y =
      (
        event.clientY -
        bounds.top
      ) / bounds.height;

    if (
      x < 0 ||
      x > 1 ||
      y < 0 ||
      y > 1
    ) {
      return null;
    }

    const distances = [
      ['left', x],
      ['right', 1 - x],
      ['top', y],
      ['bottom', 1 - y]
    ];

    distances.sort(
      (a, b) => a[1] - b[1]
    );

    // The central area is not a split
    // target, preventing accidental splits.

    return distances[0][1] <= 0.3

      ? distances[0][0]

      : null;
  }

  function canMovePane(
    sourceId,
    targetId,
    side
  ) {
    const source =
      sessions.get(sourceId);

    const target =
      sessions.get(targetId);

    if (
      !source ||
      !target ||
      !workspaces.belongsToActive(sourceId) ||
      !workspaces.belongsToActive(targetId) ||
      source.closing ||
      target.closing ||
      sourceId === targetId ||
      !side ||
      creating ||
      selecting ||
      layout.maximizedId
    ) {
      return false;
    }

    const targetGroup =
      layout.findGroup(targetId);

    if (!targetGroup) {
      return false;
    }

    const targetIds =
      layout.collect(
        targetGroup.root
      );

    if (
      !targetIds.includes(sourceId) &&
      targetIds.length >=
        MAX_VISIBLE_TERMINALS
    ) {
      return false;
    }

    const bounds =
      target.container
        .getBoundingClientRect();

    const vertical =
      side === 'left' ||
      side === 'right';

    return vertical

      ? bounds.width >=
          MIN_PANE_WIDTH * 2 +
          DIVIDER_SIZE &&
        bounds.height >=
          MIN_PANE_HEIGHT

      : bounds.height >=
          MIN_PANE_HEIGHT * 2 +
          DIVIDER_SIZE &&
        bounds.width >=
          MIN_PANE_WIDTH;
  }

  function showDropPreview(
    target,
    side
  ) {
    const bounds =
      target.container
        .getBoundingClientRect();

    const workspaceBounds =
      viewport.getBoundingClientRect();

    const rect = {
      x:
        bounds.left -
        workspaceBounds.left,

      y:
        bounds.top -
        workspaceBounds.top,

      width: bounds.width,
      height: bounds.height
    };

    if (
      side === 'left' ||
      side === 'right'
    ) {
      rect.width /= 2;

      if (side === 'right') {
        rect.x += rect.width;
      }

    } else {
      rect.height /= 2;

      if (side === 'bottom') {
        rect.y += rect.height;
      }
    }

    positionElement(
      dropPreview,
      rect
    );

    dropPreview.hidden = false;
  }

  function handlePaneDragOver(
    event,
    targetId
  ) {
    if (!draggedId) {
      return;
    }

    const target =
      sessions.get(targetId);

    if (!target) {
      return;
    }

    const side = getDropSide(
      event,
      target.container
    );

    if (
      !canMovePane(
        draggedId,
        targetId,
        side
      )
    ) {
      dropPreview.hidden = true;
      return;
    }

    event.preventDefault();

    event.dataTransfer.dropEffect =
      'move';

    clearTabDropMarkers();

    showDropPreview(
      target,
      side
    );
  }

  async function handlePaneDrop(
    event,
    targetId
  ) {
    if (!draggedId) {
      return;
    }

    event.preventDefault();

    const sourceId = draggedId;

    const target =
      sessions.get(targetId);

    const side = target

      ? getDropSide(
          event,
          target.container
        )

      : null;

    clearDragState();

    if (
      !canMovePane(
        sourceId,
        targetId,
        side
      )
    ) {
      return;
    }

    if (
      layout.move(
        sourceId,
        targetId,
        side
      )
    ) {
      applyLayout();

      await selectSession(
        sourceId
      );
    }
  }

  viewport.addEventListener(
    'dragleave',

    event => {
      if (
        !viewport.contains(
          event.relatedTarget
        )
      ) {
        dropPreview.hidden = true;
      }
    }
  );

  // Recursive geometry

  function positionElement(
    node,
    rect
  ) {
    Object.assign(
      node.style,

      {
        position: 'absolute',
        inset: 'auto',

        left: `${rect.x}px`,
        top: `${rect.y}px`,

        width: `${rect.width}px`,
        height: `${rect.height}px`
      }
    );
  }

  function setDividerRatio(
    divider,
    ratio
  ) {
    const geometry =
      divider.geometry;

    if (
      !geometry ||
      geometry.constrained ||
      geometry.available <= 0
    ) {
      return;
    }

    const bounded = Math.max(
      geometry.minRatio,

      Math.min(
        ratio,
        geometry.maxRatio
      )
    );

    layout.setRatio(
      geometry.id,
      bounded
    );

    renderGeometry();

    scheduleResize();
  }

  function createDivider(id) {
    const divider = element(
      'div',
      'terminal-nested-divider'
    );

    divider.tabIndex = 0;

    divider.setAttribute(
      'role',
      'separator'
    );

    divider.setAttribute(
      'aria-label',
      'Resize terminal split'
    );

    divider.style.touchAction =
      'none';

    let pointerId = null;

    divider.addEventListener(
      'pointerdown',

      event => {
        if (
          event.button !== 0 ||
          pointerId !== null ||
          divider.geometry?.constrained
        ) {
          return;
        }

        event.preventDefault();

        pointerId =
          event.pointerId;

        divider.setPointerCapture(
          pointerId
        );

        divider.classList.add(
          'is-dragging'
        );
      }
    );

    divider.addEventListener(
      'pointermove',

      event => {
        if (
          event.pointerId !==
          pointerId
        ) {
          return;
        }

        const geometry =
          divider.geometry;

        if (
          !geometry ||
          geometry.available <= 0
        ) {
          return;
        }

        const bounds =
          viewport
            .getBoundingClientRect();

        const vertical =
          geometry.direction ===
          'vertical';

        const position = vertical

          ? event.clientX -
              bounds.left

          : event.clientY -
              bounds.top;

        const thickness = vertical

          ? geometry.width

          : geometry.height;

        const ratio =
          (
            position -
            geometry.origin -
            thickness / 2
          ) /
          geometry.available;

        setDividerRatio(
          divider,
          ratio
        );
      }
    );

    function finishResize(event) {
      if (
        event.pointerId !==
        pointerId
      ) {
        return;
      }

      pointerId = null;

      divider.classList.remove(
        'is-dragging'
      );

      if (
        divider.hasPointerCapture(
          event.pointerId
        )
      ) {
        divider.releasePointerCapture(
          event.pointerId
        );
      }

      scheduleResize();
    }

    divider.addEventListener(
      'pointerup',
      finishResize
    );

    divider.addEventListener(
      'pointercancel',
      finishResize
    );

    divider.addEventListener(
      'lostpointercapture',
      finishResize
    );

    divider.addEventListener(
      'dblclick',

      () => setDividerRatio(
        divider,
        0.5
      )
    );

    divider.addEventListener(
      'keydown',

      event => {
        const geometry =
          divider.geometry;

        if (!geometry) {
          return;
        }

        const vertical =
          geometry.direction ===
          'vertical';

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
          event.shiftKey
            ? 0.1
            : 0.025;

        setDividerRatio(
          divider,

          geometry.ratio +

            (
              event.key === decrease

                ? -step

                : step
            )
        );
      }
    );

    viewport.append(divider);

    dividers.set(
      id,
      divider
    );

    return divider;
  }

  function renderGeometry() {
    if (disposed) return;

    const geometry =
      layout.getRectangles(
        viewport.clientWidth,
        viewport.clientHeight,
        DIVIDER_SIZE
      );

    const visible = new Set(
      geometry.panes.map(
        pane => pane.id
      )
    );

    viewport.classList.toggle(
      'is-split',
      visible.size > 1
    );

    viewport.classList.toggle(
      'is-constrained',
      geometry.constrained
    );

    for (const session of sessions.values()) {
      session.container.hidden =
        !visible.has(session.id);

      session.container.classList.toggle(
        'is-focused-terminal',

        session.id === activeSessionId
      );
    }

    for (const pane of geometry.panes) {
      const session =
        sessions.get(pane.id);

      if (session) {
        positionElement(
          session.container,
          pane
        );
      }
    }

    const dividerIds = new Set(
      geometry.dividers.map(
        item => item.id
      )
    );

    for (
      const [id, divider]
      of dividers
    ) {
      if (!dividerIds.has(id)) {
        divider.remove();

        dividers.delete(id);
      }
    }

    for (
      const rect of geometry.dividers
    ) {
      const divider =
        dividers.get(rect.id) ||
        createDivider(rect.id);

      divider.geometry = rect;

      divider.dataset.direction =
        rect.direction;

      divider.setAttribute(
        'aria-orientation',
        rect.direction
      );

      divider.setAttribute(
        'aria-valuemin',

        String(
          Math.round(
            rect.minRatio * 100
          )
        )
      );

      divider.setAttribute(
        'aria-valuemax',

        String(
          Math.round(
            rect.maxRatio * 100
          )
        )
      );

      divider.setAttribute(
        'aria-valuenow',

        String(
          Math.round(
            rect.ratio * 100
          )
        )
      );

      divider.setAttribute(
        'aria-disabled',

        String(
          rect.constrained
        )
      );

      positionElement(
        divider,
        rect
      );
    }
  }

  // Terminal resize synchronization

  function scheduleResize() {
    if (
      disposed ||
      resizeFrame !== null
    ) {
      return;
    }

    resizeFrame =
      requestAnimationFrame(() => {
        resizeFrame = null;

        if (
          disposed ||
          terminalPane.closest('[hidden]')
        ) {
          return;
        }

        renderGeometry();

        for (
          const id of getVisibleIds()
        ) {
          const session =
            sessions.get(id);

          if (
            !session ||
            session.container.hidden ||
            session.container.clientWidth < 50 ||
            session.container.clientHeight < 50
          ) {
            continue;
          }

          try {
            const proposed =
              session.fitAddon
                .proposeDimensions();

            if (!proposed) {
              continue;
            }

            const cols = Math.max(
              2,

              Math.min(
                proposed.cols,
                500
              )
            );

            const rows = Math.max(
              2,

              Math.min(
                proposed.rows,
                200
              )
            );

            if (
              !Number.isInteger(cols) ||
              !Number.isInteger(rows)
            ) {
              continue;
            }

            if (
              session.term.cols !== cols ||
              session.term.rows !== rows
            ) {
              session.term.resize(
                cols,
                rows
              );
            }

            if (
              session.status === 'running' &&
              !session.closing &&
              (
                session.lastCols !== cols ||
                session.lastRows !== rows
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
            showError(error);
          }
        }
      });
  }

  function applyLayout() {
    if (disposed) return;

    renderGeometry();
    updateTabs();
    updateStatus();
    scheduleResize();
  }

  function focusTerminal(id) {
    requestAnimationFrame(() => {
      const session =
        sessions.get(id);

      if (
        !disposed &&
        session &&
        !terminalPane.closest('[hidden]') &&
        !session.container.hidden &&
        activeSessionId === id
      ) {
        session.term.focus();
      }
    });
  }

  // Session activation

  function activateView(
    id,
    focus = false
  ) {
    if (disposed) return false;

    if (!id) {
      activeSessionId = null;
      currentWorkspace.activeSessionId = null;

      applyLayout();

      return true;
    }

    if (
      !sessions.has(id) ||
      !workspaces.belongsToActive(id)
    ) {
      return false;
    }

    if (!workspaces.select(id)) {
      return false;
    }

    activeSessionId = id;

    applyLayout();

    if (focus) {
      focusTerminal(id);
    }

    return true;
  }

  async function selectSession(
    id,
    focus = true
  ) {
    const session =
      sessions.get(id);

    if (
      disposed ||
      creating ||
      selecting ||
      !session ||
      !workspaces.belongsToActive(id) ||
      session.closing
    ) {
      return false;
    }

    clearError();

    if (activeSessionId === id) {
      activateView(id, focus);

      return true;
    }

    selecting = true;

    updateStatus();

    try {
      unwrap(
        await bridge.selectSession(id)
      );

      if (disposed) {
        return false;
      }

      activateView(
        id,
        focus
      );

      return true;

    } catch (error) {
      if (
        activeSessionId &&
        sessions.has(activeSessionId)
      ) {
        layout.activate(
          activeSessionId
        );

        applyLayout();
      }

      showError(error);

      return false;

    } finally {
      selecting = false;

      updateStatus();
    }
  }

  // Create terminal

  async function createSession(
    options = {}
  ) {
    if (
      disposed ||
      terminalPane.closest('[hidden]') ||
      creating ||
      selecting ||
      sessions.size >= MAX_TERMINALS
    ) {
      return false;
    }

    creating = true;

    clearError();

    updateStatus();

    try {
      const metadata = unwrap(
        await bridge.createSession({
          ...options,
          projectId: workspaces.getActiveProjectId()
        })
      );

      if (disposed) {
        return false;
      }

      createTerminalView(
        metadata
      );

      activateView(
        metadata.id,
        true
      );

      return true;

    } catch (error) {
      showError(error);

      return false;

    } finally {
      creating = false;

      updateStatus();
    }
  }

  // Rename terminal

  function renameSession(id) {
    const session =
      sessions.get(id);

    const view =
      tabs.get(id);

    if (
      disposed ||
      !session ||
      !view ||
      session.closing ||
      renamingId
    ) {
      return;
    }

    closeContextMenu();

    renamingId = id;

    view.tab.draggable = false;

    const input = element(
      'input',
      'terminal-rename-input'
    );

    input.type = 'text';

    input.value =
      session.name;

    input.maxLength = 80;

    input.autocomplete = 'off';
    input.spellcheck = false;

    input.setAttribute(
      'aria-label',
      'Terminal name'
    );

    view.selectButton.hidden =
      true;

    view.selectButton.after(
      input
    );

    let finished = false;

    async function finish(save) {
      if (finished) return;

      finished = true;

      const name =
        input.value.trim();

      input.remove();

      view.selectButton.hidden =
        false;

      renamingId = null;

      if (
        save &&
        name &&
        name !== session.name &&
        sessions.has(id)
      ) {
        try {
          const metadata = unwrap(
            await bridge.renameSession(
              id,
              name
            )
          );

          session.name =
            metadata.name;

          clearError();

        } catch (error) {
          showError(error);
        }
      }

      updateTabs();
      updateStatus();

      if (
        view.selectButton.isConnected
      ) {
        view.selectButton.focus();
      }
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

        } else if (
          event.key === 'Escape'
        ) {
          event.preventDefault();

          finish(false);
        }
      }
    );

    input.addEventListener(
      'blur',

      () => finish(true)
    );

    input.focus();
    input.select();
  }

  // Maximize and detach

  async function toggleMaximize(id) {
    if (
      !id ||
      !sessions.has(id)
    ) {
      return;
    }

    const selected =
      await selectSession(
        id,
        false
      );

    if (
      selected &&
      layout.toggleMaximize(id)
    ) {
      applyLayout();

      focusTerminal(id);
    }
  }

  async function detachTerminal(id) {
    if (
      !sessions.has(id) ||
      creating ||
      selecting
    ) {
      return;
    }

    if (layout.detach(id)) {
      applyLayout();

      await selectSession(id);
    }
  }

  // Terminal context menu

  function closeContextMenu() {
    contextMenu?.remove();

    contextMenu = null;
  }

  function openContextMenu(
    id,
    x,
    y
  ) {
    closeContextMenu();

    const session =
      sessions.get(id);

    if (
      !session ||
      session.closing
    ) {
      return;
    }

    const menu = element(
      'div',
      'terminal-context-menu'
    );

    menu.setAttribute(
      'role',
      'menu'
    );

    Object.assign(
      menu.style,

      {
        position: 'fixed',
        zIndex: '1000',

        minWidth: '190px',
        maxHeight: '80vh',
        overflowY: 'auto',

        padding: '5px',

        background: '#1a1d29',
        color: '#e5e7eb',

        border:
          '1px solid #363b4d',

        borderRadius: '8px',

        boxShadow:
          '0 8px 24px rgba(0,0,0,.35)'
      }
    );

    function menuItem(
      label,
      callback,
      disabled = false
    ) {
      const item = button(
        'terminal-context-item',
        label,
        label,

        () => {
          closeContextMenu();

          callback();
        }
      );

      item.setAttribute(
        'role',
        'menuitem'
      );

      item.disabled = disabled;

      Object.assign(
        item.style,

        {
          display: 'block',
          width: '100%',

          textAlign: 'left',

          padding: '7px 10px',

          border: 'none',
          borderRadius: '4px',

          background: 'transparent',

          color: disabled

            ? '#6b7280'

            : 'inherit',

          cursor: disabled

            ? 'default'

            : 'pointer'
        }
      );

      item.addEventListener(
        'pointerenter',

        () => {
          if (!item.disabled) {
            item.style.background =
              '#2b3040';
          }
        }
      );

      item.addEventListener(
        'pointerleave',

        () => {
          item.style.background =
            'transparent';
        }
      );

      menu.append(item);
    }

    menuItem(
      'Rename terminal',

      () => renameSession(id)
    );

    const group =
      layout.findGroup(id);

    const splitCount = group

      ? layout.collect(
          group.root
        ).length

      : 0;

    menuItem(
      group?.maximizedId === id

        ? 'Restore split layout'

        : 'Maximize terminal',

      () => toggleMaximize(id),

      splitCount < 2
    );

    menuItem(
      'Detach from split',

      () => detachTerminal(id),

      splitCount < 2
    );

    const colorLabel = element(
      'div',
      'terminal-context-label',
      'Tab colour'
    );

    Object.assign(
      colorLabel.style,

      {
        fontSize: '11px',
        color: '#9ca3af',
        padding: '8px 10px 4px'
      }
    );

    menu.append(colorLabel);

    const colors = element(
      'div',
      'terminal-color-options'
    );

    Object.assign(
      colors.style,

      {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px',
        padding: '6px 10px'
      }
    );

    for (
      const [label, color]
      of Object.entries(TAB_COLORS)
    ) {
      const swatch = button(
        'terminal-color-option',

        session.color === color
          ? '✓'
          : '',

        label,

        () => {
          session.color = color;

          updateTabs();

          closeContextMenu();
        }
      );

      Object.assign(
        swatch.style,

        {
          width: '19px',
          height: '19px',

          padding: '0',

          borderRadius: '50%',

          border:
            '1px solid #6b7280',

          background:
            color || '#374151',

          color: '#111827',

          cursor: 'pointer'
        }
      );

      colors.append(swatch);
    }

    menu.append(colors);

    menuItem(
      'Close terminal',

      () => closeSession(id)
    );

    document.body.append(menu);

    contextMenu = menu;

    const bounds =
      menu.getBoundingClientRect();

    menu.style.left =
      `${Math.max(
        4,

        Math.min(
          x,
          window.innerWidth -
            bounds.width - 4
        )
      )}px`;

    menu.style.top =
      `${Math.max(
        4,

        Math.min(
          y,
          window.innerHeight -
            bounds.height - 4
        )
      )}px`;
  }

  function handleOutsidePointer(event) {
    if (
      contextMenu &&
      !contextMenu.contains(
        event.target
      )
    ) {
      closeContextMenu();
    }
  }

  document.addEventListener(
    'pointerdown',
    handleOutsidePointer
  );

  // Close terminal

  function removeTerminalView(id) {
    const session =
      sessions.get(id);

    if (!session) return;

    session.inputSubscription
      ?.dispose();

    session.term.dispose();

    session.container.remove();

    tabs.get(id)?.tab.remove();

    tabs.delete(id);

    sessions.delete(id);

    pendingOutput.delete(id);

    workspaces.remove(id);

    if (renamingId === id) {
      renamingId = null;
    }

    activeSessionId = currentWorkspace.activeSessionId;
  }

  async function closeSession(id) {
    const session =
      sessions.get(id);

    if (
      disposed ||
      creating ||
      selecting ||
      !session ||
      session.closing
    ) {
      return;
    }

    if (
      session.status === 'running' ||
      session.status === 'close-failed'
    ) {
      const confirmed =
        window.confirm(
          `Close ${session.name}?\n\nRunning commands may be terminated.`
        );

      if (!confirmed) {
        return;
      }
    }

    clearError();

    session.closing = true;

    session.term.options.disableStdin =
      true;

    updateTabs();
    updateStatus();

    try {
      unwrap(
        await bridge.closeSession(id)
      );

      // Final removal is synchronized
      // through the backend closed event.

    } catch (error) {
      if (sessions.has(id)) {
        session.closing = false;

        session.status =
          session.status === 'exited'

            ? 'exited'

            : 'close-failed';

        session.term.options.disableStdin =
          true;
      }

      updateTabs();
      updateStatus();

      showError(error);
    }
  }

  // Backend event subscriptions

  subscriptions.push(
    bridge.onOutput(payload => {
      if (
        disposed ||
        !payload?.sessionId ||
        typeof payload.data !== 'string'
      ) {
        return;
      }

      const session =
        sessions.get(
          payload.sessionId
        );

      if (session) {
        session.term.write(
          payload.data
        );

        return;
      }

      // Preserve output arriving before
      // the terminal-created event.

      if (
        !pendingOutput.has(
          payload.sessionId
        ) &&
        pendingOutput.size >=
          MAX_TERMINALS
      ) {
        return;
      }

      const previous =
        pendingOutput.get(
          payload.sessionId
        ) || '';

      pendingOutput.set(
        payload.sessionId,

        (
          previous +
          payload.data
        ).slice(
          -MAX_PENDING_OUTPUT
        )
      );
    }),

    bridge.onCreated(metadata => {
      if (disposed) return;

      try {
        createTerminalView(metadata);

        if (
          metadata.active &&
          workspaces.belongsToActive(metadata.id) &&
          !creating &&
          !selecting
        ) {
          activateView(metadata.id);
        } else {
          applyLayout();
        }

      } catch (error) {
        showError(error);
      }
    }),

    bridge.onSelected(metadata => {
      if (
        disposed ||
        selecting ||
        creating
      ) {
        return;
      }

      if (
        metadata?.id &&
        sessions.has(metadata.id) &&
        workspaces.belongsToActive(metadata.id)
      ) {
        activateView(metadata.id);
      }
    }),

    bridge.onRenamed(metadata => {
      const session =
        sessions.get(metadata?.id);

      if (!session) {
        return;
      }

      session.name =
        metadata.name;

      updateTabs();
      updateStatus();
    }),

    bridge.onClosed(payload => {
      if (disposed) return;

      const id =
        payload.sessionId ||
        payload.id;

      const wasActive =
        id === activeSessionId;

      const belongedToActive =
        workspaces.belongsToActive(id);

      removeTerminalView(id);

      if (!belongedToActive) {
        updateStatus();
        return;
      }

      const fallback =
        currentWorkspace.activeSessionId ||
        layout.getVisibleIds()[0] ||
        tabOrder[0] ||
        null;

      activateView(fallback, wasActive);
    }),

    bridge.onExit(payload => {
      const session =
        sessions.get(
          payload.sessionId ||
          payload.id
        );

      if (!session) {
        return;
      }

      session.exitCode =
        payload.exitCode;

      session.status = 'exited';

      session.term.options.disableStdin =
        true;

      if (!session.closing) {
        session.term.write(
          `\r\n\r\n[Process exited with code ${payload.exitCode ?? '?'}]\r\n`
        );
      }

      updateTabs();
      updateStatus();
    }),

    bridge.onError(payload => {
      const session =
        sessions.get(
          payload?.sessionId
        );

      const prefix = session

        ? `${session.name}: `

        : '';

      showError(
        `${prefix}${payload?.message || 'Terminal error.'}`
      );
    })
  );

  // Keyboard navigation

  tabList.addEventListener(
    'keydown',

    event => {
      if (
        event.target instanceof
          HTMLInputElement ||
        ![
          'ArrowLeft',
          'ArrowRight'
        ].includes(event.key)
      ) {
        return;
      }

      const available =
        tabOrder.filter(id =>
          !sessions.get(id)?.closing
        );

      if (!available.length) {
        return;
      }

      event.preventDefault();

      const index =
        available.indexOf(
          activeSessionId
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
        available[nextIndex]
      );
    }
  );

  function handleShortcut(event) {
    if (
      disposed ||
      terminalPane.closest('[hidden]') ||
      document.querySelector('dialog[open]') ||
      event.isComposing ||
      event.repeat
    ) {
      return;
    }

    if (event.key === 'Escape') {
      closeContextMenu();
      clearDragState();

      return;
    }

    // Avoid overriding shell Ctrl+C,
    // Ctrl+D, Ctrl+W and similar commands.

    const modifier =
      event.metaKey ||
      event.ctrlKey;

    if (
      modifier &&
      event.shiftKey &&
      event.code === 'KeyT'
    ) {
      event.preventDefault();

      createSession();

      return;
    }

    if (
      modifier &&
      event.shiftKey &&
      event.code === 'KeyW' &&
      activeSessionId
    ) {
      event.preventDefault();

      closeSession(
        activeSessionId
      );
    }
  }

  document.addEventListener(
    'keydown',
    handleShortcut
  );

  // Resize observer

  const resizeObserver =
    new ResizeObserver(
      scheduleResize
    );

  resizeObserver.observe(
    viewport
  );

  // Live workspace switching

  function mountWorkspace(workspace) {
    closeContextMenu();
    clearDragState();

    for (const divider of dividers.values()) {
      divider.remove();
    }

    dividers.clear();

    currentWorkspace = workspace;
    tabOrder = workspace.tabOrder;
    layout = workspace.layout;

    activeSessionId =
      workspace.activeSessionId;

    for (const id of tabOrder) {
      const view = tabs.get(id);

      if (view) {
        tabList.append(view.tab);
      }
    }

    applyLayout();
  }

  async function switchWorkspace(projectId) {
    if (
      disposed ||
      creating ||
      selecting ||
      renamingId ||
      draggedId ||
      Array.from(sessions.values()).some(
        session => session.closing
      )
    ) {
      return false;
    }

    const previousProjectId =
      workspaces.getActiveProjectId();

    currentWorkspace.activeSessionId =
      activeSessionId;

    selecting = true;

    clearError();
    updateStatus();

    try {
      workspaces.activate(projectId);

      mountWorkspace(
        workspaces.getActive()
      );

      const id = activeSessionId;

      if (id) {
        unwrap(
          await bridge.selectSession(id)
        );

        if (disposed) {
          return false;
        }

        if (
          !sessions.has(id) ||
          !workspaces.belongsToActive(id)
        ) {
          throw new Error(
            'Workspace terminal is no longer available.'
          );
        }

        activateView(id, true);
      }

      return true;

    } catch (error) {
      if (!disposed) {
        workspaces.activate(
          previousProjectId
        );

        mountWorkspace(
          workspaces.getActive()
        );

        if (activeSessionId) {
          try {
            unwrap(
              await bridge.selectSession(
                activeSessionId
              )
            );
          } catch (restoreError) {
            console.error(
              '[DevOrbit] Workspace selection recovery failed:',
              restoreError
            );
          }
        }

        showError(error);
      }

      return false;

    } finally {
      selecting = false;

      if (!disposed) {
        updateStatus();
      }
    }
  }

  // Frontend workspace access

  window.DevOrbitTerminal = Object.freeze({
    getActiveSessionId: () =>
      activeSessionId,

    getActiveSession: () => {
      const session =
        sessions.get(activeSessionId);

      if (!session) {
        return null;
      }

      return {
        id: session.id,
        name: session.name,
        status: session.status,

        projectId:
          session.projectId || null
      };
    },

    createSession: options =>
      createSession(options),

    selectSession: id =>
      selectSession(id),

    getSessionCount: () =>
      tabOrder.length,

    getTotalSessionCount: () =>
      sessions.size,

    getWorkspaceStatistics,

    onWorkspaceChanged: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError(
          'Workspace callback must be a function.'
        );
      }

      if (disposed) {
        return () => {};
      }

      const eventName =
        'devorbit:terminal-workspaces-changed';

      const listener = event => {
        callback(event.detail);
      };

      window.addEventListener(
        eventName,
        listener
      );

      return () => {
        window.removeEventListener(
          eventName,
          listener
        );
      };
    },

    getActiveProjectId: () =>
      workspaces.getActiveProjectId(),

    switchWorkspace: projectId =>
      switchWorkspace(projectId),

    whenReady: async () => {
      const ready = await initializationPromise;

      if (!ready || disposed) {
        throw new Error(
          'Terminal workspace initialization failed.'
        );
      }

      return true;
    },

    refreshLayout: () => {
      if (
        disposed ||
        terminalPane.closest('[hidden]')
      ) {
        return;
      }

      applyLayout();
    },

    suspendView: () => {
      closeContextMenu();
      clearDragState();
    }
  });

  // Renderer cleanup

  window.addEventListener(
    'pagehide',

    () => {
      disposed = true;

      resizeObserver.disconnect();

      closeContextMenu();

      clearDragState();

      document.removeEventListener(
        'pointerdown',
        handleOutsidePointer
      );

      document.removeEventListener(
        'keydown',
        handleShortcut
      );

      if (resizeFrame !== null) {
        cancelAnimationFrame(
          resizeFrame
        );
      }

      for (
        const unsubscribe
        of subscriptions
      ) {
        unsubscribe();
      }

      for (
        const divider
        of dividers.values()
      ) {
        divider.remove();
      }

      dividers.clear();

      for (
        const id
        of Array.from(sessions.keys())
      ) {
        removeTerminalView(id);
      }

      pendingOutput.clear();

      workspaces.clear();
    },

    { once: true }
  );

  // Initialization

  async function initialize() {
    try {
      const existing = unwrap(
        await bridge.listSessions()
      );

      if (disposed) return;

      if (!Array.isArray(existing)) {
        throw new Error(
          'Invalid terminal session list.'
        );
      }

      for (const metadata of existing) {
        createTerminalView(
          metadata
        );
      }

      if (tabOrder.length) {
        const active = existing.find(
          session =>
            session.active &&
            workspaces.belongsToActive(session.id)
        );

        activateView(
          active?.id ||
          tabOrder[0],

          false
        );

      } else {
        applyLayout();
      }

      return true;

    } catch (error) {
      showError(error);

      return false;
    }
  }

  updateStatus();

  initializationPromise = initialize();
})();
