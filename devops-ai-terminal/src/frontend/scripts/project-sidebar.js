
(() => {
    'use strict';

    const bridge = window.devorbitWorkspace;
    const terminal = window.DevOrbitTerminal;
    const projectController = window.DevOrbitProjects;
    const view = window.DevOrbitViewManager;

    let initialized = false;
    let disposed = false;
    let busy = false;

    let projects = [];
    let statistics = null;
    let refreshVersion = 0;
    let renaming = false;
    let refreshDeferred = false;

    let elements;
    let observer;

    const events = new AbortController();
    const subscriptions = [];

    function unwrap(response) {
        if (!response?.success) {
            throw new Error(
                response?.error ||
                'Workspace operation failed.'
            );
        }

        return response.data;
    }

    function listen(target, event, callback) {
        target.addEventListener(
            event,
            callback,
            { signal: events.signal }
        );
    }

    function getElements() {
        return {
            workspace:
                document.getElementById('workspace'),

            sidebar:
                document.getElementById('project-sidebar'),

            toggle:
                document.getElementById('toggle-project-sidebar'),

            close:
                document.getElementById('close-project-sidebar'),

            general:
                document.getElementById('sidebar-general-workspace'),

            generalCount:
                document.getElementById('sidebar-general-count'),

            list:
                document.getElementById('sidebar-project-list'),

            create:
                document.getElementById('sidebar-create-project'),

            newProject:
                document.getElementById('sidebar-new-project'),

            openProject:
                document.getElementById('sidebar-open-project'),

            status:
                document.getElementById('project-sidebar-status')
        };
    }

    function setStatus(message = '', error = false) {
        elements.status.textContent = message;

        elements.status.hidden = !message;

        elements.status.dataset.error =
            String(error);
    }

    function getStatistics(projectId) {
        return statistics?.workspaces.find(
            item => item.projectId === projectId
        ) || {
            total: 0,
            running: 0,
            exited: 0,
            closing: 0,
            unavailable: 0
        };
    }

    function setBusy(value) {
        busy = Boolean(value);

        for (
            const button of
            elements.sidebar.querySelectorAll('button')
        ) {
            if (button !== elements.close) {
                button.disabled = busy;
            }
        }

        elements.sidebar.setAttribute(
            'aria-busy',
            String(busy)
        );
    }

    // Sidebar visibility

    function setVisible(visible) {
        if (disposed) return;

        visible = Boolean(visible);

        elements.sidebar.hidden = !visible;

        elements.workspace.classList.toggle(
            'sidebar-hidden',
            !visible
        );

        elements.toggle.textContent = visible
            ? 'Hide Projects'
            : 'Show Projects';

        elements.toggle.setAttribute(
            'aria-expanded',
            String(visible)
        );

        window.dispatchEvent(
            new Event('devorbit:workspace-layout-changed')
        );

        terminal.refreshLayout();

        if (!visible && !elements.toggle.hidden) {
            elements.toggle.focus();
        }
    }

    function syncVisibility() {
        elements.toggle.hidden =
            elements.workspace.hidden;

        if (!elements.workspace.hidden) {
            refreshProjects();
        }
    }

    // Workspace indicators

    function updateCount(node, stats) {
        node.textContent = String(stats.running);

        node.hidden = stats.total === 0;

        node.title =
            `${stats.running} running, ` +
            `${stats.exited} exited, ` +
            `${stats.closing} closing, ` +
            `${stats.unavailable} unavailable`;

        node.setAttribute(
            'aria-label',
            node.title
        );
    }

    function updateIndicators() {
        const activeId =
            statistics?.activeProjectId ?? null;

        const generalActive = activeId === null;

        elements.general.classList.toggle(
            'is-active',
            generalActive
        );

        elements.general.setAttribute(
            'aria-current',
            generalActive ? 'true' : 'false'
        );

        updateCount(
            elements.generalCount,
            getStatistics(null)
        );

        for (
            const row of
            elements.list.querySelectorAll(
                '.project-sidebar-row'
            )
        ) {
            const id = row.dataset.projectId;

            const stats = getStatistics(id);

            const button = row.querySelector(
                '.project-sidebar-item'
            );

            const dot = row.querySelector(
                '.project-sidebar-project-dot'
            );

            const count = row.querySelector(
                '.project-sidebar-count'
            );

            const active = id === activeId;

            button.classList.toggle(
                'is-active',
                active
            );

            button.setAttribute(
                'aria-current',
                active ? 'true' : 'false'
            );

            dot.classList.toggle(
                'is-running',
                stats.running > 0
            );

            updateCount(count, stats);
        }
    }

    // Navigation

    async function openGeneral() {
        if (busy || disposed) return;

        setBusy(true);
        setStatus('Opening general terminal...');

        try {
            const opened = await view.openTerminal();

            if (!opened) {
                throw new Error(
                    'Unable to open general terminal.'
                );
            }

            setStatus();

        } catch (error) {
            setStatus(error.message, true);

        } finally {
            if (!disposed) {
                setBusy(false);
                updateIndicators();
            }
        }
    }

    async function openProject(projectId) {
        if (busy || disposed) return;

        setBusy(true);

        try {
            const opened =
                await projectController.openFromSidebar(
                    projectId,
                    elements.status
                );

            if (opened) {
                setStatus();
            } else if (
                elements.status.dataset.error !== 'true'
            ) {
                setStatus(
                    'Unable to open project workspace.',
                    true
                );
            }

        } catch (error) {
            setStatus(error.message, true);

        } finally {
            if (!disposed) {
                setBusy(false);
                updateIndicators();
            }
        }
    }

    // Project renaming

    function renameProject(project, nameNode) {
        if (busy || disposed) return;

        setBusy(true);

        renaming = true;

        const input = document.createElement('input');

        input.type = 'text';
        input.value = project.name;
        input.maxLength = 120;
        input.autocomplete = 'off';
        input.spellcheck = false;

        input.className =
            'project-sidebar-rename-input';

        input.setAttribute(
            'aria-label',
            'Project name'
        );

        const item = nameNode.closest('button');

        // Keep the input outside the disabled button.

        item.hidden = true;
        item.after(input);

        let finished = false;

        async function finish(save) {
            if (finished) return;

            finished = true;
            renaming = false;

            const name = input.value.trim();

            input.remove();
            item.hidden = false;

            try {
                if (
                    save &&
                    name &&
                    name !== project.name
                ) {
                    unwrap(
                        await bridge.renameProject(
                            project.id,
                            name
                        )
                    );

                    await refreshProjects();

                    setStatus();
                }

            } catch (error) {
                setStatus(error.message, true);

            } finally {
                if (!disposed) {
                    setBusy(false);

                    if (refreshDeferred) {
                        refreshDeferred = false;
                        await refreshProjects();
                    }
                }
            }
        }

        input.addEventListener('keydown', event => {
            event.stopPropagation();

            if (event.isComposing) return;

            if (event.key === 'Enter') {
                event.preventDefault();
                finish(true);

            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
        });

        input.addEventListener(
            'blur',
            () => finish(true)
        );

        input.focus();
        input.select();
    }

    // Project list

    function renderProjects() {
        elements.list.replaceChildren();

        if (!projects.length) {
            const empty = document.createElement('p');

            empty.className = 'project-sidebar-empty';

            empty.textContent =
                'No registered projects yet.';

            elements.list.append(empty);
        }

        for (const project of projects) {
            const row = document.createElement('div');

            row.className = 'project-sidebar-row';

            row.dataset.projectId = project.id;

            const item = document.createElement('button');

            item.type = 'button';
            item.className = 'project-sidebar-item';

            item.title = project.root_path || project.name;

            const dot = document.createElement('span');

            dot.className =
                'project-sidebar-project-dot';

            dot.setAttribute('aria-hidden', 'true');

            const name = document.createElement('span');

            name.className =
                'project-sidebar-item-name';

            name.textContent = project.name;

            const count = document.createElement('span');

            count.className =
                'project-sidebar-count';

            count.hidden = true;

            item.append(dot, name, count);

            item.addEventListener(
                'click',
                () => openProject(project.id)
            );

            const rename = document.createElement('button');

            rename.type = 'button';

            rename.className =
                'project-sidebar-icon-button ' +
                'project-sidebar-rename';

            rename.textContent = '✎';

            rename.title = `Rename ${project.name}`;

            rename.setAttribute(
                'aria-label',
                rename.title
            );

            rename.addEventListener(
                'click',
                () => renameProject(project, name)
            );

            row.append(item, rename);

            elements.list.append(row);
        }

        updateIndicators();
        setBusy(busy);
    }

    async function refreshProjects() {
        if (disposed) return;

        if (renaming) {
            refreshDeferred = true;
            return;
        }

        refreshDeferred = false;

        const version = ++refreshVersion;

        try {
            const result = unwrap(
                await bridge.listProjects()
            );

            if (
                disposed ||
                version !== refreshVersion
            ) {
                return;
            }

            if (!Array.isArray(result)) {
                throw new Error(
                    'Invalid project list.'
                );
            }

            if (renaming) {
                refreshDeferred = true;
                return;
            }

            projects = result;

            renderProjects();

        } catch (error) {
            if (
                !disposed &&
                version === refreshVersion
            ) {
                setStatus(error.message, true);
            }
        }
    }

    // Initialization

    function init() {
        if (initialized || disposed) return;

        elements = getElements();

        if (
            !bridge ||
            !terminal?.getWorkspaceStatistics ||
            !terminal?.onWorkspaceChanged ||
            !projectController?.openFromSidebar ||
            !view ||
            Object.values(elements).some(
                element => !element
            )
        ) {
            console.error(
                '[DevOrbit] Project sidebar unavailable.'
            );

            return;
        }

        initialized = true;

        statistics =
            terminal.getWorkspaceStatistics();

        listen(
            elements.toggle,
            'click',
            () => setVisible(elements.sidebar.hidden)
        );

        listen(
            elements.close,
            'click',
            () => setVisible(false)
        );

        listen(
            elements.general,
            'click',
            openGeneral
        );

        listen(
            elements.create,
            'click',
            () => projectController.showCreateDialog()
        );

        listen(
            elements.newProject,
            'click',
            () => projectController.showCreateDialog()
        );

        listen(
            elements.openProject,
            'click',
            () => projectController.showOpenDialog()
        );

        subscriptions.push(
            terminal.onWorkspaceChanged(snapshot => {
                if (disposed) return;

                statistics = snapshot;

                updateIndicators();
            })
        );

        subscriptions.push(
            bridge.onProjectChanged(() => {
                if (!disposed) {
                    refreshProjects();
                }
            })
        );

        observer = new MutationObserver(
            syncVisibility
        );

        observer.observe(
            elements.workspace,
            {
                attributes: true,
                attributeFilter: ['hidden']
            }
        );

        listen(window, 'pagehide', () => {
            disposed = true;

            refreshVersion += 1;

            observer?.disconnect();

            events.abort();

            for (const unsubscribe of subscriptions) {
                unsubscribe?.();
            }

            subscriptions.length = 0;
        });

        setVisible(true);

        elements.toggle.hidden =
            elements.workspace.hidden;

        refreshProjects();
    }

    window.DevOrbitProjectSidebar = Object.freeze({
        init,

        show: () => setVisible(true),

        hide: () => setVisible(false),

        refresh: refreshProjects,

        isVisible: () =>
            Boolean(elements && !elements.sidebar.hidden)
    });

})();
