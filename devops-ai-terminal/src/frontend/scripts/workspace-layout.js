(() => {
    'use strict';

    const workspace =
        document.getElementById('workspace');

    const divider =
        document.getElementById('workspace-divider');

    const assistant =
        document.getElementById('assistant-pane');

    const toggleButton =
        document.getElementById('toggle-assistant');

    const closeButton =
        document.getElementById('close-assistant');

    const autoToggle =
        document.getElementById('auto-analysis-toggle');

    const toolbarStatus =
        document.getElementById('toolbar-ai-status');

    if (
        !workspace ||
        !divider ||
        !assistant ||
        !toggleButton ||
        !closeButton ||
        !autoToggle ||
        !toolbarStatus
    ) {
        console.error(
            '[DevOrbit] Workspace elements not found.'
        );

        return;
    }

    // ==========================================
    // 1. WORKSPACE STATE
    // ==========================================

    const MIN_ASSISTANT_WIDTH = 260;
    const MIN_TERMINAL_WIDTH = 240;
    const DEFAULT_ASSISTANT_WIDTH = 420;

    let assistantVisible = true;
    let preferredWidth = DEFAULT_ASSISTANT_WIDTH;
    let activePointer = null;

    // ==========================================
    // 2. PANEL WIDTH MANAGEMENT
    // ==========================================

    function getWidthLimits() {
        const availableWidth = workspace.clientWidth;

        const maxWidth = Math.max(
            0,
            Math.min(
                availableWidth * 0.65,
                availableWidth -
                    MIN_TERMINAL_WIDTH -
                    divider.offsetWidth
            )
        );

        return {
            min: Math.min(
                MIN_ASSISTANT_WIDTH,
                maxWidth
            ),
            max: maxWidth
        };
    }

    function applyAssistantWidth() {
        if (!assistantVisible) return;

        const { min, max } = getWidthLimits();

        const width = Math.round(
            Math.max(
                min,
                Math.min(preferredWidth, max)
            )
        );

        workspace.style.setProperty(
            '--assistant-width',
            `${width}px`
        );

        divider.setAttribute(
            'aria-valuemin',
            String(Math.round(min))
        );

        divider.setAttribute(
            'aria-valuemax',
            String(Math.round(max))
        );

        divider.setAttribute(
            'aria-valuenow',
            String(width)
        );
    }

    // ==========================================
    // 3. PANEL VISIBILITY
    // ==========================================

    function setAssistantVisible(visible) {
        assistantVisible = Boolean(visible);

        workspace.classList.toggle(
            'assistant-hidden',
            !assistantVisible
        );

        toggleButton.textContent =
            assistantVisible
                ? 'Hide AI'
                : 'Show AI';

        toggleButton.setAttribute(
            'aria-expanded',
            String(assistantVisible)
        );

        if (assistantVisible) {
            applyAssistantWidth();
        } else {
            toggleButton.focus();
        }
    }

    toggleButton.addEventListener('click', () => {
        setAssistantVisible(!assistantVisible);
    });

    closeButton.addEventListener('click', () => {
        setAssistantVisible(false);
    });

    // ==========================================
    // 4. DRAGGABLE DIVIDER
    // ==========================================

    divider.addEventListener('pointerdown', event => {
        if (
            event.button !== 0 ||
            activePointer !== null
        ) {
            return;
        }

        event.preventDefault();

        activePointer = event.pointerId;

        divider.setPointerCapture(event.pointerId);

        workspace.classList.add('resizing');

        document.body.classList.add(
            'workspace-resizing'
        );
    });

    divider.addEventListener('pointermove', event => {
        if (event.pointerId !== activePointer) {
            return;
        }

        const bounds =
            workspace.getBoundingClientRect();

        const { min, max } = getWidthLimits();

        const requestedWidth =
            bounds.right -
            event.clientX -
            divider.offsetWidth / 2;

        preferredWidth = Math.max(
            min,
            Math.min(requestedWidth, max)
        );

        applyAssistantWidth();
    });

    function finishResize(event) {
        if (event.pointerId !== activePointer) {
            return;
        }

        activePointer = null;

        workspace.classList.remove('resizing');

        document.body.classList.remove(
            'workspace-resizing'
        );

        if (
            divider.hasPointerCapture(event.pointerId)
        ) {
            divider.releasePointerCapture(
                event.pointerId
            );
        }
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

    // Double-click to restore default width

    divider.addEventListener('dblclick', () => {
        preferredWidth = DEFAULT_ASSISTANT_WIDTH;

        applyAssistantWidth();
    });

    // Keyboard-accessible resizing

    divider.addEventListener('keydown', event => {
        if (
            event.key !== 'ArrowLeft' &&
            event.key !== 'ArrowRight'
        ) {
            return;
        }

        event.preventDefault();

        const { min, max } = getWidthLimits();

        const step = event.shiftKey ? 50 : 20;

        const currentWidth = assistant.offsetWidth;

        preferredWidth = Math.max(
            min,
            Math.min(
                currentWidth +
                    (
                        event.key === 'ArrowLeft'
                            ? step
                            : -step
                    ),
                max
            )
        );

        applyAssistantWidth();
    });

    // ==========================================
    // 5. WINDOW RESIZE MANAGEMENT
    // ==========================================

    const workspaceObserver =
        new ResizeObserver(() => {
            applyAssistantWidth();
        });

    workspaceObserver.observe(workspace);

    // ==========================================
    // 6. AUTOMATIC AI STATUS
    // ==========================================

    function syncAutoStatus() {
        const enabled = autoToggle.checked;

        toolbarStatus.textContent =
            enabled
                ? 'Auto AI: On'
                : 'Auto AI: Off';

        toolbarStatus.dataset.enabled =
            String(enabled);
    }

    autoToggle.addEventListener(
        'change',
        syncAutoStatus
    );

    // Existing AI settings can update the
    // checkbox programmatically after IPC calls.
    // Refresh the read-only toolbar indicator.

    const statusTimer = setInterval(
        syncAutoStatus,
        500
    );

    window.addEventListener('pagehide', () => {
        clearInterval(statusTimer);

        workspaceObserver.disconnect();
    }, { once: true });

    // ==========================================
    // 7. INITIALIZATION
    // ==========================================

    applyAssistantWidth();

    syncAutoStatus();

})();