
(() => {
    'use strict';

    const bridge = window.devorbitWorkspace;

    let initialized = false;
    let disposed = false;
    let busy = false;

    let elements = null;
    let events = null;

    let projects = [];
    let selectedDirectory = null;
    let duplicateProject = null;

    function getElements() {
        return {
            createButton:
                document.getElementById('welcome-create-project'),

            openButton:
                document.getElementById('welcome-open-project'),

            createDialog:
                document.getElementById('create-project-dialog'),

            openDialog:
                document.getElementById('open-project-dialog'),

            createForm:
                document.getElementById('create-project-form'),

            name:
                document.getElementById('project-name'),

            directory:
                document.getElementById('project-directory'),

            description:
                document.getElementById('project-description'),

            browse:
                document.getElementById('project-browse-directory'),

            duplicateNotice:
                document.getElementById('project-duplicate-notice'),

            openDuplicate:
                document.getElementById('project-open-duplicate'),

            createSubmit:
                document.getElementById('project-create-submit'),

            createStatus:
                document.getElementById('create-project-status'),

            openStatus:
                document.getElementById('open-project-status'),

            search:
                document.getElementById('project-search'),

            projectList:
                document.getElementById('registered-projects'),

            createFromList:
                document.getElementById('project-create-from-list')
        };
    }

    function unwrap(response) {
        if (!response || response.success !== true) {
            const error = new Error(
                response?.error ||
                'The workspace operation failed.'
            );

            error.code = response?.code;

            throw error;
        }

        return response.data;
    }

    function listen(target, event, callback) {
        target.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    function setStatus(element, message = '', isError = false) {
        if (disposed) return;

        element.textContent = message;
        element.hidden = !message;

        element.dataset.error =
            String(Boolean(isError));
    }

    function updateCreateAvailability() {
        elements.createSubmit.disabled =
            busy ||
            !selectedDirectory ||
            Boolean(duplicateProject) ||
            !elements.name.value.trim();
    }

    function setBusy(value) {
        busy = Boolean(value);

        for (const dialog of [
            elements.createDialog,
            elements.openDialog
        ]) {
            dialog.setAttribute(
                'aria-busy',
                String(busy)
            );

            for (const control of dialog.querySelectorAll(
                'button, input, textarea'
            )) {
                control.disabled = busy;
            }
        }

        elements.createButton.disabled = busy;
        elements.openButton.disabled = busy;

        updateCreateAvailability();
    }

    function closeDialog(dialog) {
        if (dialog.open) {
            dialog.close();
        }
    }

    function closeDialogs() {
        closeDialog(elements.createDialog);
        closeDialog(elements.openDialog);
    }

    function resetCreateForm() {
        elements.createForm.reset();

        selectedDirectory = null;
        duplicateProject = null;

        elements.duplicateNotice.hidden = true;

        setStatus(elements.createStatus);

        updateCreateAvailability();
    }

    function showCreateDialog() {
        if (busy || disposed) return;

        closeDialogs();
        resetCreateForm();

        elements.createDialog.showModal();
        elements.name.focus();
    }

    async function browseDirectory() {
        if (busy || disposed) return;

        setBusy(true);

        setStatus(
            elements.createStatus,
            'Selecting project directory...'
        );

        try {
            const selection = unwrap(
                await bridge.selectDirectory()
            );

            if (disposed) return;

            if (!selection) {
                setStatus(elements.createStatus);
                return;
            }

            selectedDirectory = selection.rootPath;

            duplicateProject =
                selection.existingProject || null;

            elements.directory.value =
                selectedDirectory;

            if (!elements.name.value.trim()) {
                elements.name.value =
                    String(
                        selection.suggestedName || ''
                    ).slice(0, 120);
            }

            elements.duplicateNotice.hidden =
                !duplicateProject;

            setStatus(elements.createStatus);

        } catch (error) {
            setStatus(
                elements.createStatus,
                error.message,
                true
            );

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    function renderProjects() {
        const query =
            elements.search.value.trim().toLowerCase();

        const filtered = projects.filter(project => {
            const searchable = [
                project.name,
                project.root_path,
                project.description
            ].join(' ').toLowerCase();

            return searchable.includes(query);
        });

        elements.projectList.replaceChildren();

        if (!filtered.length) {
            const empty = document.createElement('p');

            empty.className = 'registered-project-empty';

            empty.textContent = projects.length
                ? 'No projects match your search.'
                : 'No registered projects yet. Create your first workspace.';

            elements.projectList.append(empty);

            return;
        }

        for (const project of filtered) {
            const button =
                document.createElement('button');

            button.type = 'button';
            button.className = 'registered-project-item';
            button.disabled = busy;

            const name =
                document.createElement('span');

            name.className =
                'registered-project-name';

            name.textContent =
                project.name || 'Unnamed project';

            const directory =
                document.createElement('span');

            directory.className =
                'registered-project-path';

            directory.textContent =
                project.root_path || '';

            button.append(name, directory);

            if (project.description) {
                const description =
                    document.createElement('span');

                description.className =
                    'registered-project-description';

                description.textContent =
                    project.description;

                button.append(description);
            }

            button.addEventListener('click', () => {
                openExistingProject(
                    project.id,
                    elements.openStatus
                );
            });

            elements.projectList.append(button);
        }
    }

    async function showOpenDialog() {
        if (busy || disposed) return;

        closeDialogs();

        projects = [];

        elements.search.value = '';
        elements.projectList.replaceChildren();

        elements.openDialog.showModal();

        setBusy(true);

        setStatus(
            elements.openStatus,
            'Loading registered projects...'
        );

        try {
            const result = unwrap(
                await bridge.listProjects()
            );

            if (disposed) return;

            if (!Array.isArray(result)) {
                throw new Error(
                    'Invalid project list.'
                );
            }

            projects = result;

            renderProjects();

            setStatus(elements.openStatus);

        } catch (error) {
            setStatus(
                elements.openStatus,
                error.message,
                true
            );

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    async function restoreProjectContext(projectId) {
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

    async function enterProject(project) {
        const view =
            window.DevOrbitViewManager;

        if (!view?.openProjectWorkspace) {
            throw new Error(
                'Project navigation is unavailable.'
            );
        }

        const opened =
            await view.openProjectWorkspace(project.id);

        if (!opened) {
            throw new Error(
                'Unable to initialize the project workspace.'
            );
        }

        closeDialogs();
    }

    async function openExistingProject(
        projectId,
        statusElement
    ) {
        if (busy || disposed) return;

        setBusy(true);

        setStatus(
            statusElement,
            'Opening project workspace...'
        );

        let previousProjectId = null;
        let contextChanged = false;

        try {
            const previous = unwrap(
                await bridge.getActiveProject()
            );

            previousProjectId =
                previous?.id || null;

            const project = unwrap(
                await bridge.openProject(projectId)
            );

            contextChanged = true;

            await enterProject(project);

        } catch (error) {
            let message = error.message;

            if (contextChanged && !disposed) {
                try {
                    await restoreProjectContext(
                        previousProjectId
                    );
                } catch (restoreError) {
                    console.error(
                        '[DevOrbit] Project recovery failed:',
                        restoreError
                    );

                    message +=
                        ' Previous project context could not be restored.';
                }
            }

            setStatus(
                statusElement,
                message,
                true
            );

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    async function openFromSidebar(projectId, statusElement) {
        if (!initialized || busy || disposed) {
            return false;
        }

        await openExistingProject(
            projectId,
            statusElement
        );

        return (
            window.DevOrbitTerminal
                ?.getActiveProjectId() === projectId
        );
    }

    async function createProject(event) {
        event.preventDefault();

        if (
            busy ||
            disposed ||
            !selectedDirectory ||
            duplicateProject
        ) {
            return;
        }

        const name =
            elements.name.value.trim();

        if (!name) {
            setStatus(
                elements.createStatus,
                'Enter a project name.',
                true
            );

            return;
        }

        setBusy(true);

        setStatus(
            elements.createStatus,
            'Creating project workspace...'
        );

        let previousProjectId = null;
        let registeredProject = null;

        try {
            const previous = unwrap(
                await bridge.getActiveProject()
            );

            previousProjectId =
                previous?.id || null;

            registeredProject = unwrap(
                await bridge.createProject({
                    name,
                    rootPath: selectedDirectory,
                    description:
                        elements.description.value.trim()
                })
            );

            await enterProject(registeredProject);

        } catch (error) {
            let message = error.message;

            if (registeredProject && !disposed) {
                duplicateProject = registeredProject;

                elements.duplicateNotice.hidden = false;

                message =
                    'Project registered, but its terminal workspace could not be opened. ' +
                    'Use Open Existing Project to retry. ' +
                    message;

                try {
                    await restoreProjectContext(
                        previousProjectId
                    );
                } catch (restoreError) {
                    console.error(
                        '[DevOrbit] Project recovery failed:',
                        restoreError
                    );

                    message +=
                        ' Previous project context could not be restored.';
                }
            }

            if (
                error.code === 'PROJECT_ALREADY_EXISTS' &&
                !registeredProject
            ) {
                selectedDirectory = null;

                elements.directory.value = '';

                message +=
                    ' Select the directory again to open the registered project.';
            }

            setStatus(
                elements.createStatus,
                message,
                true
            );

        } finally {
            if (!disposed) {
                setBusy(false);
            }
        }
    }

    function init() {
        if (initialized || disposed) return;

        if (!bridge) {
            throw new Error(
                'Workspace bridge is unavailable.'
            );
        }

        elements = getElements();

        const missing = Object.entries(elements)
            .filter(([, element]) => !element)
            .map(([name]) => name);

        if (missing.length) {
            throw new Error(
                `Missing project elements: ${missing.join(', ')}`
            );
        }

        events = new AbortController();

        listen(
            elements.createButton,
            'click',
            showCreateDialog
        );

        listen(
            elements.openButton,
            'click',
            showOpenDialog
        );

        listen(
            elements.browse,
            'click',
            browseDirectory
        );

        listen(
            elements.name,
            'input',
            updateCreateAvailability
        );

        listen(
            elements.createForm,
            'submit',
            createProject
        );

        listen(
            elements.search,
            'input',
            renderProjects
        );

        listen(
            elements.createFromList,
            'click',
            showCreateDialog
        );

        listen(
            elements.openDuplicate,
            'click',
            () => {
                if (duplicateProject) {
                    openExistingProject(
                        duplicateProject.id,
                        elements.createStatus
                    );
                }
            }
        );

        for (const dialog of [
            elements.createDialog,
            elements.openDialog
        ]) {
            listen(dialog, 'cancel', event => {
                if (busy) {
                    event.preventDefault();
                }
            });

            for (const button of dialog.querySelectorAll(
                '[data-project-close]'
            )) {
                listen(button, 'click', () => {
                    if (!busy) {
                        closeDialog(dialog);
                    }
                });
            }
        }

        initialized = true;

        elements.createButton.disabled = false;
        elements.openButton.disabled = false;

        updateCreateAvailability();

        window.addEventListener(
            'pagehide',
            () => {
                disposed = true;
                events.abort();
            },
            { once: true }
        );
    }

    window.DevOrbitProjects = Object.freeze({
        openFromSidebar,
        init,
        showCreateDialog,
        showOpenDialog
    });

})();
