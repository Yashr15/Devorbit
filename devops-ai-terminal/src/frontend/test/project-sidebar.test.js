
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    createEnvironment,
    FixtureEvent,
    deferred,
    flushAsync,
    success,
    failure
} = require('./helpers/dom-fixture');

const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';

function createStatistics(activeProjectId = null, workspaces = []) {
    return {
        activeProjectId,
        totalSessions: workspaces.reduce(
            (total, workspace) => total + workspace.total,
            0
        ),
        workspaces
    };
}

function workspaceStats(projectId, running = 0, exited = 0) {
    return {
        projectId,
        total: running + exited,
        running,
        exited,
        closing: 0,
        unavailable: 0
    };
}

function createHarness(options = {}) {
    let projects = options.projects ?? [
        {
            id: PROJECT_A,
            name: 'Frontend',
            root_path: '/projects/frontend'
        },
        {
            id: PROJECT_B,
            name: 'Backend',
            root_path: '/projects/backend'
        }
    ];

    let statistics =
        options.statistics ??
        createStatistics();

    const projectListeners = new Set();
    const workspaceListeners = new Set();

    const calls = {
        list: 0,
        rename: [],
        open: [],
        general: 0,
        createDialog: 0,
        openDialog: 0,
        refreshLayout: 0
    };

    const bridge = {
        async listProjects() {
            calls.list++;

            return success(
                projects.map(project => ({ ...project }))
            );
        },

        async renameProject(id, name) {
            calls.rename.push({ id, name });

            projects = projects.map(project =>
                project.id === id
                    ? { ...project, name }
                    : project
            );

            for (const callback of projectListeners) {
                callback();
            }

            return success(
                projects.find(project => project.id === id)
            );
        },

        onProjectChanged(callback) {
            projectListeners.add(callback);

            return () =>
                projectListeners.delete(callback);
        }
    };

    function publishStatistics(snapshot) {
        statistics = snapshot;

        for (const callback of workspaceListeners) {
            callback(snapshot);
        }
    }

    const terminal = {
        getWorkspaceStatistics() {
            return statistics;
        },

        onWorkspaceChanged(callback) {
            workspaceListeners.add(callback);

            return () =>
                workspaceListeners.delete(callback);
        },

        refreshLayout() {
            calls.refreshLayout++;
        }
    };

    const projectController = {
        async openFromSidebar(id) {
            calls.open.push(id);

            publishStatistics({
                ...statistics,
                activeProjectId: id
            });

            return true;
        },

        showCreateDialog() {
            calls.createDialog++;
        },

        showOpenDialog() {
            calls.openDialog++;
        }
    };

    const view = {
        async openTerminal() {
            calls.general++;

            publishStatistics({
                ...statistics,
                activeProjectId: null
            });

            return true;
        }
    };

    const env = createEnvironment({
        devorbitWorkspace: bridge,
        DevOrbitTerminal: terminal,
        DevOrbitProjects: projectController,
        DevOrbitViewManager: view
    });

    const document = env.document;

    const workspace = document.addElement('workspace');

    workspace.hidden =
        options.workspaceHidden ?? false;

    const sidebar = document.addElement(
        'project-sidebar',
        'aside',
        workspace
    );

    const toggle = document.addElement(
        'toggle-project-sidebar',
        'button'
    );

    const close = document.addElement(
        'close-project-sidebar',
        'button',
        sidebar
    );

    const general = document.addElement(
        'sidebar-general-workspace',
        'button',
        sidebar
    );

    const generalCount = document.addElement(
        'sidebar-general-count',
        'span',
        general
    );

    const list = document.addElement(
        'sidebar-project-list',
        'div',
        sidebar
    );

    const create = document.addElement(
        'sidebar-create-project',
        'button',
        sidebar
    );

    const newProject = document.addElement(
        'sidebar-new-project',
        'button',
        sidebar
    );

    const openProject = document.addElement(
        'sidebar-open-project',
        'button',
        sidebar
    );

    const status = document.addElement(
        'project-sidebar-status',
        'p',
        sidebar
    );

    env.loadScript('project-sidebar.js');

    const api = env.window.DevOrbitProjectSidebar;

    function getRow(id) {
        return list
            .querySelectorAll('.project-sidebar-row')
            .find(row => row.dataset.projectId === id);
    }

    function getItem(id) {
        return getRow(id).querySelector(
            '.project-sidebar-item'
        );
    }

    function getName(id) {
        return getRow(id).querySelector(
            '.project-sidebar-item-name'
        );
    }

    function getCount(id) {
        return getRow(id).querySelector(
            '.project-sidebar-count'
        );
    }

    function beginRename(id) {
        getRow(id)
            .querySelector('.project-sidebar-rename')
            .click();

        return getRow(id).querySelector('input');
    }

    function pressKey(element, key) {
        element.dispatchEvent(
            new FixtureEvent('keydown', { key })
        );
    }

    function notifyProjectsChanged() {
        for (const callback of projectListeners) {
            callback();
        }
    }

    return {
        ...env,
        api,
        bridge,
        terminal,
        projectController,
        view,
        calls,
        workspace,
        sidebar,
        toggle,
        close,
        general,
        generalCount,
        list,
        create,
        newProject,
        openProject,
        status,
        getRow,
        getItem,
        getName,
        getCount,
        beginRename,
        pressKey,
        publishStatistics,
        notifyProjectsChanged,
        projectListeners,
        workspaceListeners,

        setProjects(value) {
            projects = value;
        }
    };
}

async function setup(t, options = {}) {
    const harness = createHarness(options);

    t.after(() => harness.dispose());

    harness.api.init();

    await flushAsync();

    return harness;
}


// 1. Initial rendering

test('sidebar initializes with one project-list request', async t => {
    const h = await setup(t);

    assert.equal(h.calls.list, 1);

    assert.equal(
        h.list.querySelectorAll('.project-sidebar-row').length,
        2
    );

    assert.equal(h.getName(PROJECT_A).textContent, 'Frontend');
    assert.equal(h.getName(PROJECT_B).textContent, 'Backend');
});


// 2. Empty project list

test('sidebar displays an empty-project message', async t => {
    const h = await setup(t, {
        projects: []
    });

    assert.equal(
        h.list.querySelectorAll('.project-sidebar-row').length,
        0
    );

    assert.match(
        h.list.textContent,
        /No registered projects yet/
    );
});


// 3. Safe text rendering

test('project names are rendered as literal text', async t => {
    const name = '<img src=x onerror=alert(1)>';

    const h = await setup(t, {
        projects: [
            {
                id: PROJECT_A,
                name,
                root_path: '/projects/test'
            }
        ]
    });

    assert.equal(
        h.getName(PROJECT_A).textContent,
        name
    );

    assert.equal(
        h.list.querySelectorAll('img').length,
        0
    );
});


// 4. General workspace highlighting

test('general terminal is highlighted initially', async t => {
    const h = await setup(t);

    assert.equal(
        h.general.classList.contains('is-active'),
        true
    );

    assert.equal(
        h.general.getAttribute('aria-current'),
        'true'
    );

    assert.equal(
        h.getItem(PROJECT_A).classList.contains('is-active'),
        false
    );
});


// 5. Project highlighting

test('active project changes update sidebar highlighting', async t => {
    const h = await setup(t);

    h.publishStatistics(
        createStatistics(PROJECT_B)
    );

    assert.equal(
        h.general.classList.contains('is-active'),
        false
    );

    assert.equal(
        h.getItem(PROJECT_B).classList.contains('is-active'),
        true
    );

    assert.equal(
        h.getItem(PROJECT_A).classList.contains('is-active'),
        false
    );

    assert.equal(
        h.getItem(PROJECT_B).getAttribute('aria-current'),
        'true'
    );
});


// 6. Running terminal counts

test('terminal counts remain independent per workspace', async t => {
    const h = await setup(t);

    h.publishStatistics(
        createStatistics(PROJECT_A, [
            workspaceStats(null, 2),
            workspaceStats(PROJECT_A, 3),
            workspaceStats(PROJECT_B, 1)
        ])
    );

    assert.equal(h.generalCount.textContent, '2');
    assert.equal(h.getCount(PROJECT_A).textContent, '3');
    assert.equal(h.getCount(PROJECT_B).textContent, '1');

    assert.equal(h.getCount(PROJECT_A).hidden, false);
});


// 7. Exited terminal statistics

test('exited terminals are not counted as running', async t => {
    const h = await setup(t);

    h.publishStatistics(
        createStatistics(PROJECT_A, [
            workspaceStats(PROJECT_A, 0, 2)
        ])
    );

    const count = h.getCount(PROJECT_A);

    assert.equal(count.textContent, '0');
    assert.equal(count.hidden, false);

    assert.match(count.title, /2 exited/);

    assert.equal(
        h.getRow(PROJECT_A)
            .querySelector('.project-sidebar-project-dot')
            .classList.contains('is-running'),
        false
    );
});


// 8. Empty workspace counts

test('empty workspaces hide terminal count indicators', async t => {
    const h = await setup(t);

    assert.equal(h.generalCount.hidden, true);
    assert.equal(h.getCount(PROJECT_A).hidden, true);
    assert.equal(h.getCount(PROJECT_B).hidden, true);
});


// 9. Project navigation

test('clicking a project invokes project navigation', async t => {
    const h = await setup(t);

    h.getItem(PROJECT_B).click();

    await flushAsync();

    assert.deepEqual(h.calls.open, [PROJECT_B]);

    assert.equal(
        h.getItem(PROJECT_B).classList.contains('is-active'),
        true
    );

    assert.equal(h.status.hidden, true);

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 10. General terminal navigation

test('general terminal navigation restores general selection', async t => {
    const h = await setup(t, {
        statistics: createStatistics(PROJECT_A)
    });

    h.general.click();

    await flushAsync();

    assert.equal(h.calls.general, 1);

    assert.equal(
        h.general.classList.contains('is-active'),
        true
    );

    assert.equal(
        h.getItem(PROJECT_A).classList.contains('is-active'),
        false
    );
});


// 11. Failed project navigation

test('failed navigation displays an error and preserves selection', async t => {
    const h = await setup(t, {
        statistics: createStatistics(PROJECT_A)
    });

    h.projectController.openFromSidebar =
        async () => false;

    h.getItem(PROJECT_B).click();

    await flushAsync();

    assert.equal(h.status.dataset.error, 'true');
    assert.equal(h.status.hidden, false);

    assert.equal(
        h.getItem(PROJECT_A).classList.contains('is-active'),
        true
    );

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 12. Concurrent navigation protection

test('sidebar blocks overlapping navigation requests', async t => {
    const h = await setup(t);

    const pending = deferred();

    h.projectController.openFromSidebar = id => {
        h.calls.open.push(id);

        return pending.promise;
    };

    h.getItem(PROJECT_A).click();
    h.getItem(PROJECT_B).click();
    h.general.click();

    assert.deepEqual(h.calls.open, [PROJECT_A]);
    assert.equal(h.calls.general, 0);

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'true'
    );

    pending.resolve(true);

    await flushAsync();

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 13. Dialog navigation

test('sidebar actions open the correct project dialogs', async t => {
    const h = await setup(t);

    h.create.click();
    h.newProject.click();
    h.openProject.click();

    assert.equal(h.calls.createDialog, 2);
    assert.equal(h.calls.openDialog, 1);
});


// 14. Rename confirmation

test('Enter saves a trimmed project name', async t => {
    const h = await setup(t);

    const input = h.beginRename(PROJECT_A);

    assert.ok(input);

    input.value = '  Updated Frontend  ';

    h.pressKey(input, 'Enter');

    await flushAsync();

    assert.deepEqual(h.calls.rename, [
        {
            id: PROJECT_A,
            name: 'Updated Frontend'
        }
    ]);

    assert.equal(
        h.getName(PROJECT_A).textContent,
        'Updated Frontend'
    );

    assert.equal(
        h.getRow(PROJECT_A).querySelector('input'),
        null
    );
});


// 15. Rename cancellation

test('Escape cancels project renaming', async t => {
    const h = await setup(t);

    const input = h.beginRename(PROJECT_A);

    input.value = 'Cancelled name';

    h.pressKey(input, 'Escape');

    await flushAsync();

    assert.equal(h.calls.rename.length, 0);

    assert.equal(
        h.getName(PROJECT_A).textContent,
        'Frontend'
    );

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 16. Refresh during inline renaming

test('project refresh does not destroy active rename input', async t => {
    const h = await setup(t);

    const input = h.beginRename(PROJECT_A);

    input.value = 'Unsaved name';

    const previousRequests = h.calls.list;

    h.notifyProjectsChanged();

    await flushAsync();

    assert.equal(h.calls.list, previousRequests);

    assert.equal(
        h.getRow(PROJECT_A).querySelector('input'),
        input
    );

    assert.equal(input.value, 'Unsaved name');

    h.pressKey(input, 'Escape');

    await flushAsync();

    assert.equal(
        h.calls.list,
        previousRequests + 1
    );

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 17. In-flight refresh during renaming

test('in-flight project refresh preserves active editing', async t => {
    const h = await setup(t);

    const originalListProjects = h.bridge.listProjects;
    const pending = deferred();

    h.bridge.listProjects = () => pending.promise;

    const refresh = h.api.refresh();

    const input = h.beginRename(PROJECT_A);

    input.value = 'Editing in progress';

    pending.resolve(success([
        {
            id: PROJECT_A,
            name: 'External update',
            root_path: '/projects/frontend'
        }
    ]));

    await refresh;

    assert.equal(
        h.getRow(PROJECT_A).querySelector('input'),
        input
    );

    assert.equal(input.value, 'Editing in progress');

    h.bridge.listProjects = originalListProjects;

    h.pressKey(input, 'Escape');

    await flushAsync();

    assert.equal(
        h.sidebar.getAttribute('aria-busy'),
        'false'
    );
});


// 18. Out-of-order asynchronous responses

test('stale project-list responses cannot overwrite newer data', async t => {
    const h = await setup(t);

    const first = deferred();
    const second = deferred();

    let requests = 0;

    h.bridge.listProjects = () => {
        requests++;

        return requests === 1
            ? first.promise
            : second.promise;
    };

    const olderRefresh = h.api.refresh();
    const newerRefresh = h.api.refresh();

    second.resolve(success([
        {
            id: PROJECT_A,
            name: 'Newest name',
            root_path: '/projects/frontend'
        }
    ]));

    await newerRefresh;

    first.resolve(success([
        {
            id: PROJECT_A,
            name: 'Stale name',
            root_path: '/projects/frontend'
        }
    ]));

    await olderRefresh;

    assert.equal(
        h.getName(PROJECT_A).textContent,
        'Newest name'
    );
});


// 19. Sidebar visibility

test('sidebar collapses and expands without changing workspace', async t => {
    const h = await setup(t);

    const previousRefreshes = h.calls.refreshLayout;

    h.close.click();

    assert.equal(h.sidebar.hidden, true);

    assert.equal(
        h.workspace.classList.contains('sidebar-hidden'),
        true
    );

    assert.equal(
        h.toggle.getAttribute('aria-expanded'),
        'false'
    );

    assert.equal(h.api.isVisible(), false);

    h.toggle.click();

    assert.equal(h.sidebar.hidden, false);
    assert.equal(h.api.isVisible(), true);

    assert.equal(
        h.workspace.classList.contains('sidebar-hidden'),
        false
    );

    assert.equal(
        h.calls.refreshLayout,
        previousRefreshes + 2
    );

    assert.equal(h.calls.open.length, 0);
    assert.equal(h.calls.general, 0);
});


// 20. Lifecycle cleanup

test('sidebar releases subscriptions and observers on disposal', async t => {
    const h = await setup(t);

    assert.equal(h.projectListeners.size, 1);
    assert.equal(h.workspaceListeners.size, 1);

    h.dispose();

    assert.equal(h.projectListeners.size, 0);
    assert.equal(h.workspaceListeners.size, 0);

    assert.equal(
        h.mutationObservers[0].disconnected,
        true
    );

    assert.equal(
        h.toggle.listenerCount('click'),
        0
    );

    const previousRequests = h.calls.list;

    await h.api.refresh();

    assert.equal(h.calls.list, previousRequests);
});
