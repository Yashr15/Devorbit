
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
                document.getElementById('welcome-open-terminal'),

            assistantToggle:
                document.getElementById('toggle-assistant'),

            status:
                document.getElementById('welcome-status')
        };
    }

    function listen(target, event, callback) {
        target.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    function unwrap(response) {
        if (!response || response.success !== true) {
            throw new Error(
                response?.error ||
                'Workspace operation failed.'
            );
        }

        return response.data;
    }

    function setStatus(message = '', isError = false) {
        if (!elements || disposed) return;

        elements.status.textContent = message;
        elements.status.hidden = !message;

        elements.status.dataset.error =
            String(Boolean(isError));
    }

    function setBusy(value) {
        navigating = Boolean(value);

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
        if (!initialized || navigating || disposed) {
            return false;
        }

        setStatus();

        return showView(VIEW.WELCOME);
    }

    async function restoreBackendContext(
        bridge,
        projectId
    ) {
        if (projectId) {
            unwrap(
                await bridge.openProject(projectId)
            );
        } else {
            unwrap(
                await bridge.closeProject()
            );
        }
    }

    async function navigateWorkspace(projectId) {
        if (
            !initialized ||
            disposed ||
            navigating
        ) {
            return false;
        }

        const terminal =
            window.DevOrbitTerminal;

        const bridge =
            window.devorbitWorkspace;

        if (!terminal || !bridge) {
            setStatus(
                'Workspace services are unavailable.',
                true
            );

            return false;
        }

        const previousView = currentView;

        let previousProjectId = null;
        let previousBackendProjectId = null;

        let switched = false;
        let backendChanged = false;

        setBusy(true);

        setStatus(
            projectId
                ? 'Opening project workspace...'
                : 'Opening terminal workspace...'
        );

        try {
            const ready =
                await terminal.whenReady();

            if (ready === false || disposed) {
                throw new Error(
                    'Terminal controller is unavailable.'
                );
            }

            previousProjectId =
                terminal.getActiveProjectId();

            const backendProject = unwrap(
                await bridge.getActiveProject()
            );

            previousBackendProjectId =
                backendProject?.id || null;

            if (disposed) return false;

            /*
             * Project registration and opening are
             * managed by project-controller.js.
             *
             * General terminal navigation clears
             * the active backend project context.
             */

            if (projectId === null) {
                unwrap(
                    await bridge.closeProject()
                );

                backendChanged =
                    previousBackendProjectId !== null;

            } else if (
                previousBackendProjectId !== projectId
            ) {
                throw new Error(
                    'The requested project is not active.'
                );
            }

            if (disposed) return false;

            switched =
                await terminal.switchWorkspace(
                    projectId
                );

            if (!switched) {
                throw new Error(
                    'Unable to switch terminal workspace.'
                );
            }

            if (disposed) return false;

            showView(VIEW.WORKSPACE);

            /*
             * Reuse existing terminal instances.
             * Create a terminal only when the
             * selected workspace is empty.
             */

            if (!terminal.getSessionCount()) {
                const created =
                    await terminal.createSession({
                        projectId
                    });

                if (!created) {
                    throw new Error(
                        'Unable to create a terminal session.'
                    );
                }
            }

            if (disposed) return false;

            terminal.refreshLayout();

            setStatus();

            return true;

        } catch (error) {
            if (disposed) return false;

            const recoveryErrors = [];

            if (backendChanged) {
                try {
                    await restoreBackendContext(
                        bridge,
                        previousBackendProjectId
                    );
                } catch (restoreError) {
                    recoveryErrors.push(
                        'Backend project recovery failed.'
                    );

                    console.error(
                        '[DevOrbit] Backend recovery failed:',
                        restoreError
                    );
                }
            }

            if (switched) {
                try {
                    const restored =
                        await terminal.switchWorkspace(
                            previousProjectId
                        );

                    if (!restored) {
                        throw new Error(
                            'Previous workspace could not be restored.'
                        );
                    }
                } catch (restoreError) {
                    recoveryErrors.push(
                        'Terminal workspace recovery failed.'
                    );

                    console.error(
                        '[DevOrbit] Terminal recovery failed:',
                        restoreError
                    );
                }
            }

            if (disposed) return false;

            showView(
                recoveryErrors.length
                    ? VIEW.WELCOME
                    : previousView || VIEW.WELCOME
            );

            const message = [
                error?.message ||
                    'Unable to open workspace.',
                ...recoveryErrors
            ].join(' ');

            setStatus(message, true);

            console.error(
                '[DevOrbit] Workspace navigation failed:',
                error
            );

            return false;

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    function openTerminal() {
        return navigateWorkspace(null);
    }

    function openProjectWorkspace(projectId) {
        if (
            typeof projectId !== 'string' ||
            !projectId.trim()
        ) {
            return Promise.resolve(false);
        }

        return navigateWorkspace(projectId);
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

        openProjectWorkspace,

        getCurrentView: () =>
            currentView,

        isWorkspaceVisible: () =>
            currentView === VIEW.WORKSPACE
    });

})();
