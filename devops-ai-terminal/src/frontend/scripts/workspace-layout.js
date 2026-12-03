
(() => {
    'use strict';

    const workspace = document.getElementById('workspace');
    const divider = document.getElementById('workspace-divider');
    const assistant = document.getElementById('assistant-pane');
    const toggleButton = document.getElementById('toggle-assistant');
    const closeButton = document.getElementById('close-assistant');
    const toolbarStatus = document.getElementById('toolbar-ai-status');

    const ai = window.devorbitAI;

    if (!workspace || !divider || !assistant || !toggleButton || !closeButton) {
        console.error('[DevOrbit] Workspace elements not found.');
        return;
    }

    const MIN_ASSISTANT_WIDTH = 260;
    const MIN_TERMINAL_WIDTH = 240;
    const DEFAULT_ASSISTANT_WIDTH = 420;

    const events = new AbortController();
    const subscriptions = [];

    let assistantVisible = true;
    let preferredWidth = DEFAULT_ASSISTANT_WIDTH;
    let activePointer = null;
    let resizeStart = null;
    let disposed = false;
    let statusVersion = 0;

    function listen(target, event, callback) {
        target.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(value, max));
    }

    // Panel dimensions

    function getWidthLimits() {
        const sidebar =
            document.getElementById('project-sidebar');

        const sidebarWidth =
            sidebar && !sidebar.hidden
                ? sidebar.getBoundingClientRect().width
                : 0;

        const available = Math.max(
            0,
            workspace.clientWidth - sidebarWidth
        );

        const max = Math.max(0, Math.floor(Math.min(
            available * 0.65,
            available - MIN_TERMINAL_WIDTH - divider.offsetWidth
        )));

        return {
            min: Math.min(MIN_ASSISTANT_WIDTH, max),
            max
        };
    }

    function applyAssistantWidth() {
        if (disposed || !assistantVisible) return;

        const { min, max } = getWidthLimits();
        const width = Math.round(clamp(preferredWidth, min, max));
        const cssWidth = `${width}px`;

        if (workspace.style.getPropertyValue('--assistant-width') !== cssWidth) {
            workspace.style.setProperty('--assistant-width', cssWidth);
        }

        divider.setAttribute('aria-valuemin', String(min));
        divider.setAttribute('aria-valuemax', String(max));
        divider.setAttribute('aria-valuenow', String(width));
        divider.setAttribute('aria-disabled', String(min === max));
    }

    listen(
        window,
        'devorbit:workspace-layout-changed',
        applyAssistantWidth
    );

    function setAssistantWidth(width) {
        if (!Number.isFinite(width)) return;

        const { min, max } = getWidthLimits();
        preferredWidth = clamp(width, min, max);

        applyAssistantWidth();
    }

    // Panel visibility

    function setAssistantVisible(visible) {
        if (disposed) return;

        assistantVisible = Boolean(visible);

        if (!assistantVisible) {
            finishResize();
        }

        workspace.classList.toggle('assistant-hidden', !assistantVisible);

        assistant.hidden = !assistantVisible;
        divider.hidden = !assistantVisible;

        toggleButton.textContent = assistantVisible ? 'Hide AI' : 'Show AI';
        toggleButton.setAttribute('aria-expanded', String(assistantVisible));

        if (assistantVisible) {
            applyAssistantWidth();
        } else {
            toggleButton.focus();
        }
    }

    listen(toggleButton, 'click', () => {
        setAssistantVisible(!assistantVisible);
    });

    listen(closeButton, 'click', () => {
        setAssistantVisible(false);
    });

    // Pointer resizing

    listen(divider, 'pointerdown', event => {
        if (!assistantVisible || event.button !== 0 || activePointer !== null) {
            return;
        }

        const { min, max } = getWidthLimits();
        if (min === max) return;

        event.preventDefault();

        activePointer = event.pointerId;

        resizeStart = {
            x: event.clientX,
            width: assistant.getBoundingClientRect().width
        };

        divider.setPointerCapture(activePointer);

        workspace.classList.add('resizing');
        document.body.classList.add('workspace-resizing');
    });

    listen(divider, 'pointermove', event => {
        if (event.pointerId !== activePointer || !resizeStart) return;

        const delta = resizeStart.x - event.clientX;

        setAssistantWidth(resizeStart.width + delta);
    });

    function finishResize(event) {
        if (activePointer === null) return;
        if (event && event.pointerId !== activePointer) return;

        const pointerId = activePointer;

        activePointer = null;
        resizeStart = null;

        workspace.classList.remove('resizing');
        document.body.classList.remove('workspace-resizing');

        if (divider.hasPointerCapture(pointerId)) {
            divider.releasePointerCapture(pointerId);
        }
    }

    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        listen(divider, event, finishResize);
    }

    listen(divider, 'dblclick', () => {
        preferredWidth = DEFAULT_ASSISTANT_WIDTH;
        applyAssistantWidth();
    });

    // Keyboard resizing

    listen(divider, 'keydown', event => {
        if (!assistantVisible) return;

        const { min, max } = getWidthLimits();
        const current = assistant.getBoundingClientRect().width;
        const step = event.shiftKey ? 50 : 20;

        switch (event.key) {
            case 'ArrowLeft':
                setAssistantWidth(current + step);
                break;

            case 'ArrowRight':
                setAssistantWidth(current - step);
                break;

            case 'Home':
                setAssistantWidth(min);
                break;

            case 'End':
                setAssistantWidth(max);
                break;

            default:
                return;
        }

        event.preventDefault();
    });

    // Responsive workspace

    const observer = new ResizeObserver(applyAssistantWidth);
    observer.observe(workspace);

    // Backend-driven automatic AI status

    function updateAutoStatus(status) {
        if (disposed || !toolbarStatus) return;

        const known = typeof status?.automaticAnalysis === 'boolean';
        const enabled = known && status.automaticAnalysis;

        toolbarStatus.textContent = known
            ? `Auto AI: ${enabled ? 'On' : 'Off'}`
            : 'Auto AI: Unknown';

        toolbarStatus.dataset.enabled = String(enabled);
    }

    async function initializeAutoStatus() {
        if (!toolbarStatus) return;

        updateAutoStatus(null);

        if (!ai) return;

        try {
            if (typeof ai.onStatusChanged === 'function') {
                subscriptions.push(ai.onStatusChanged(status => {
                    statusVersion++;
                    updateAutoStatus(status);
                }));
            }

            const version = statusVersion;
            const response = await ai.getStatus();

            if (disposed || version !== statusVersion) return;

            if (!response?.success) {
                throw new Error(response?.error || 'AI status unavailable.');
            }

            updateAutoStatus(response.data);

        } catch (error) {
            if (!disposed) {
                console.error('[DevOrbit] AI status unavailable:', error.message);
            }
        }
    }

    // Public workspace controls

    window.DevOrbitWorkspaceLayout = Object.freeze({
        showAssistant: () => setAssistantVisible(true),
        hideAssistant: () => setAssistantVisible(false),
        toggleAssistant: () => setAssistantVisible(!assistantVisible),
        isAssistantVisible: () => assistantVisible,

        resetAssistantWidth: () => {
            preferredWidth = DEFAULT_ASSISTANT_WIDTH;
            applyAssistantWidth();
        }
    });

    // Cleanup

    window.addEventListener('pagehide', () => {
        disposed = true;

        finishResize();
        observer.disconnect();
        events.abort();

        for (const unsubscribe of subscriptions) {
            unsubscribe();
        }
    }, { once: true });

    // Initialization

    toggleButton.setAttribute('aria-controls', assistant.id);
    divider.setAttribute('aria-controls', assistant.id);
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-orientation', 'vertical');

    setAssistantVisible(true);
    initializeAutoStatus();
})();
