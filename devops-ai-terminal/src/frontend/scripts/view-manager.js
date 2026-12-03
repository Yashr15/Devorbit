
(() => {
    'use strict';

    const VIEW = Object.freeze({
        WELCOME: 'welcome',
        WORKSPACE: 'workspace'
    });

    let initialized = false;
    let disposed = false;
    let navigating = false;
    let currentView = null;

    let elements = null;
    let events = null;

    function getElements() {
        return {
            welcome:
                document.getElementById('welcome-view'),

            welcomeTitle:
                document.getElementById('welcome-title'),

            workspace:
                document.getElementById('workspace'),

            homeButton:
                document.getElementById('open-home'),

            openTerminalButton:
                document.getElementById(
                    'welcome-open-terminal'
                ),

            assistantToggle:
                document.getElementById(
                    'toggle-assistant'
                ),

            status:
                document.getElementById('welcome-status')
        };
    }

    function listen(target, event, callback) {
        target.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    function setStatus(message = '', isError = false) {
        if (!elements || disposed) return;

        elements.status.textContent = message;
        elements.status.hidden = !message;

        elements.status.dataset.error =
            String(Boolean(isError));
    }

    function setBusy(busy) {
        navigating = Boolean(busy);

        elements.openTerminalButton.disabled =
            navigating;

        elements.homeButton.disabled =
            navigating;

        elements.welcome.setAttribute(
            'aria-busy',
            String(navigating)
        );
    }

    function showView(view) {
        if (!initialized || disposed) {
            return false;
        }

        if (!Object.values(VIEW).includes(view)) {
            return false;
        }

        const isWorkspace =
            view === VIEW.WORKSPACE;

        currentView = view;

        document.body.dataset.view = view;

        elements.welcome.hidden =
            isWorkspace;

        elements.workspace.hidden =
            !isWorkspace;

        elements.homeButton.hidden =
            !isWorkspace;

        elements.assistantToggle.hidden =
            !isWorkspace;

        if (isWorkspace) {
            window.DevOrbitTerminal?.refreshLayout();

        } else {
            window.DevOrbitTerminal?.suspendView();

            elements.welcomeTitle.focus({
                preventScroll: true
            });
        }

        return true;
    }

    function showWelcome() {
        if (navigating || disposed) {
            return false;
        }

        setStatus();

        return showView(VIEW.WELCOME);
    }

    async function openTerminal() {
        if (
            !initialized ||
            disposed ||
            navigating
        ) {
            return false;
        }

        const terminal =
            window.DevOrbitTerminal;

        if (!terminal) {
            setStatus(
                'Terminal controller is unavailable.',
                true
            );

            return false;
        }

        setBusy(true);

        setStatus(
            'Opening terminal workspace...'
        );

        try {
            await terminal.whenReady();

            if (disposed) {
                return false;
            }

            // Reveal the workspace before mounting
            // or fitting a terminal.

            showView(VIEW.WORKSPACE);

            if (!terminal.getSessionCount()) {
                const created =
                    await terminal.createSession({
                        projectId: null
                    });

                if (!created) {
                    throw new Error(
                        'Unable to create a terminal session.'
                    );
                }

            } else {
                const active =
                    terminal.getActiveSessionId();

                if (active) {
                    await terminal.selectSession(
                        active
                    );
                }
            }

            if (disposed) {
                return false;
            }

            terminal.refreshLayout();

            setStatus();

            return true;

        } catch (error) {
            if (!disposed) {
                showView(VIEW.WELCOME);

                setStatus(
                    error?.message ||
                    'Unable to open terminal workspace.',
                    true
                );

                console.error(
                    '[DevOrbit] Workspace navigation failed:',
                    error
                );
            }

            return false;

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    function init() {
        if (initialized || disposed) {
            return;
        }

        elements = getElements();

        const missing = Object.entries(elements)
            .filter(([, element]) => !element)
            .map(([name]) => name);

        if (missing.length) {
            throw new Error(
                `Missing view elements: ${missing.join(', ')}`
            );
        }

        events = new AbortController();

        initialized = true;

        listen(
            elements.openTerminalButton,
            'click',
            openTerminal
        );

        listen(
            elements.homeButton,
            'click',
            showWelcome
        );

        showWelcome();

        window.addEventListener(
            'pagehide',
            () => {
                disposed = true;
                events.abort();
            },
            { once: true }
        );
    }

    window.DevOrbitViewManager = Object.freeze({
        init,

        showWelcome,

        openTerminal,

        getCurrentView: () =>
            currentView,

        isWorkspaceVisible: () =>
            currentView === VIEW.WORKSPACE
    });

})();
