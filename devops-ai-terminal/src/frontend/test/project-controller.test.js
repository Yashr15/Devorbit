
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
const PROJECT_C = '33333333-3333-4333-8333-333333333333';

function createHarness(options = {}) {
    const projects = [
        {
            id: PROJECT_A,
            name: 'Frontend',
            root_path: '/projects/frontend',
            description: 'React application'
        },
        {
            id: PROJECT_B,
            name: 'Backend',
            root_path: '/projects/backend',
            description: 'API services'
        }
    ];

    let activeProjectId =
        options.activeProjectId ?? null;

    const calls = {
        list: 0,
        select: 0,
        create: [],
        open: [],
        close: 0,
        navigate: []
    };

    const bridge = {
        async listProjects() {
            calls.list++;

            return success(projects);
        },

        async getActiveProject() {
            return success(
                projects.find(
                    project => project.id === activeProjectId
                ) || null
            );
        },

        async selectDirectory() {
            calls.select++;

            return success({
                rootPath: '/projects/new-project',
                suggestedName: 'new-project',
                existingProject: null
            });
        },

        async createProject(payload) {
            calls.create.push(payload);

            const project = {
                id: PROJECT_C,
                name: payload.name,
                root_path: payload.rootPath,
                description: payload.description
            };

            projects.push(project);

            activeProjectId = project.id;

            return success(project);
        },

        async openProject(id) {
            calls.open.push(id);

            const project = projects.find(
                item => item.id === id
            );

            if (!project) {
                return failure('Project not found.');
            }

            activeProjectId = id;

            return success(project);
        },

        async closeProject() {
            calls.close++;

            activeProjectId = null;

            return success();
        }
    };

    const view = {
        async openProjectWorkspace(id) {
            calls.navigate.push(id);

            return true;
        }
    };

    const env = createEnvironment({
        devorbitWorkspace: bridge,
        DevOrbitViewManager: view,

        DevOrbitTerminal: {
            getActiveProjectId() {
                return activeProjectId;
            }
        }
    });

    const document = env.document;

    const createButton = document.addElement(
        'welcome-create-project',
        'button'
    );

    const openButton = document.addElement(
        'welcome-open-project',
        'button'
    );

    const createDialog = document.addElement(
        'create-project-dialog',
        'dialog'
    );

    const openDialog = document.addElement(
        'open-project-dialog',
        'dialog'
    );

    const createForm = document.addElement(
        'create-project-form',
        'form',
        createDialog
    );

    const name = document.addElement(
        'project-name',
        'input',
        createForm
    );

    const directory = document.addElement(
        'project-directory',
        'input',
        createForm
    );

    const description = document.addElement(
        'project-description',
        'textarea',
        createForm
    );

    const browse = document.addElement(
        'project-browse-directory',
        'button',
        createForm
    );

    const duplicateNotice = document.addElement(
        'project-duplicate-notice',
        'div',
        createForm
    );

    const openDuplicate = document.addElement(
        'project-open-duplicate',
        'button',
        duplicateNotice
    );

    const createSubmit = document.addElement(
        'project-create-submit',
        'button',
        createForm
    );

    const createStatus = document.addElement(
        'create-project-status',
        'p',
        createDialog
    );

    const openStatus = document.addElement(
        'open-project-status',
        'p',
        openDialog
    );

    const search = document.addElement(
        'project-search',
        'input',
        openDialog
    );

    const projectList = document.addElement(
        'registered-projects',
        'div',
        openDialog
    );

    const createFromList = document.addElement(
        'project-create-from-list',
        'button',
        openDialog
    );

    const createClose = document.addElement(
        'test-create-close',
        'button',
        createDialog
    );

    createClose.setAttribute(
        'data-project-close',
        ''
    );

    const openClose = document.addElement(
        'test-open-close',
        'button',
        openDialog
    );

    openClose.setAttribute(
        'data-project-close',
        ''
    );

    const sidebarStatus = document.addElement(
        'test-sidebar-status',
        'p'
    );

    env.loadScript('project-controller.js');

    const api = env.window.DevOrbitProjects;

    async function selectDirectory() {
        browse.click();

        await flushAsync();
    }

    function setName(value) {
        name.value = value;

        name.dispatchEvent(
            new FixtureEvent('input')
        );
    }

    function setSearch(value) {
        search.value = value;

        search.dispatchEvent(
            new FixtureEvent('input')
        );
    }

    async function submit() {
        const event = new FixtureEvent('submit');

        createForm.dispatchEvent(event);

        assert.equal(event.defaultPrevented, true);

        await flushAsync();
    }

    function registeredItems() {
        return projectList.querySelectorAll(
            '.registered-project-item'
        );
    }

    return {
        ...env,
        api,
        bridge,
        view,
        projects,
        calls,
        createButton,
        openButton,
        createDialog,
        openDialog,
        createForm,
        name,
        directory,
        description,
        browse,
        duplicateNotice,
        openDuplicate,
        createSubmit,
        createStatus,
        openStatus,
        search,
        projectList,
        createFromList,
        createClose,
        openClose,
        sidebarStatus,
        selectDirectory,
        setName,
        setSearch,
        submit,
        registeredItems,

        getActiveProjectId() {
            return activeProjectId;
        }
    };
}

function setup(t, options = {}) {
    const h = createHarness(options);

    t.after(() => h.dispose());

    h.api.init();

    return h;
}


// 1. Controller initialization

test('project controller enables welcome actions', t => {
    const h = setup(t);

    assert.equal(h.createButton.disabled, false);
    assert.equal(h.openButton.disabled, false);
    assert.equal(h.createSubmit.disabled, true);

    assert.equal(
        typeof h.api.openFromSidebar,
        'function'
    );
});


// 2. Create dialog initialization

test('create dialog opens with a clean form', t => {
    const h = setup(t);

    h.name.value = 'Previous name';
    h.description.value = 'Previous description';
    h.directory.value = '/previous';

    h.createButton.click();

    assert.equal(h.createDialog.open, true);
    assert.equal(h.name.value, '');
    assert.equal(h.description.value, '');
    assert.equal(h.directory.value, '');

    assert.equal(h.duplicateNotice.hidden, true);
    assert.equal(h.createSubmit.disabled, true);

    assert.equal(
        h.document.activeElement,
        h.name
    );
});


// 3. Directory selection

test('directory selection populates path and suggested name', async t => {
    const h = setup(t);

    h.api.showCreateDialog();

    await h.selectDirectory();

    assert.equal(h.calls.select, 1);

    assert.equal(
        h.directory.value,
        '/projects/new-project'
    );

    assert.equal(
        h.name.value,
        'new-project'
    );

    assert.equal(h.createSubmit.disabled, false);
});


// 4. Preserve manually entered name

test('directory selection preserves a custom project name', async t => {
    const h = setup(t);

    h.api.showCreateDialog();

    h.setName('Custom project');

    await h.selectDirectory();

    assert.equal(
        h.name.value,
        'Custom project'
    );
});


// 5. Cancelled directory selection

test('cancelled directory selection does not enable creation', async t => {
    const h = setup(t);

    h.bridge.selectDirectory =
        async () => success(null);

    h.api.showCreateDialog();

    await h.selectDirectory();

    assert.equal(h.directory.value, '');
    assert.equal(h.createSubmit.disabled, true);
    assert.equal(h.browse.disabled, false);
});


// 6. Directory selection failure

test('directory selection failure is reported', async t => {
    const h = setup(t);

    h.bridge.selectDirectory =
        async () => failure('Directory unavailable.');

    h.api.showCreateDialog();

    await h.selectDirectory();

    assert.equal(
        h.createStatus.textContent,
        'Directory unavailable.'
    );

    assert.equal(
        h.createStatus.dataset.error,
        'true'
    );

    assert.equal(h.createSubmit.disabled, true);
    assert.equal(h.browse.disabled, false);
});


// 7. Duplicate directory detection

test('registered directory prevents duplicate creation', async t => {
    const h = setup(t);

    h.bridge.selectDirectory = async () =>
        success({
            rootPath: '/projects/frontend',
            suggestedName: 'Frontend',
            existingProject: h.projects[0]
        });

    h.api.showCreateDialog();

    await h.selectDirectory();

    assert.equal(h.duplicateNotice.hidden, false);
    assert.equal(h.createSubmit.disabled, true);

    await h.submit();

    assert.equal(h.calls.create.length, 0);
});


// 8. Open existing duplicate

test('duplicate directory can open its registered project', async t => {
    const h = setup(t);

    h.bridge.selectDirectory = async () =>
        success({
            rootPath: '/projects/frontend',
            suggestedName: 'Frontend',
            existingProject: h.projects[0]
        });

    h.api.showCreateDialog();

    await h.selectDirectory();

    h.openDuplicate.click();

    await flushAsync();

    assert.deepEqual(h.calls.open, [PROJECT_A]);
    assert.deepEqual(h.calls.navigate, [PROJECT_A]);

    assert.equal(h.createDialog.open, false);
    assert.equal(h.calls.create.length, 0);
});


// 9. Required project name

test('blank project name prevents registration', async t => {
    const h = setup(t);

    h.api.showCreateDialog();

    await h.selectDirectory();

    h.setName('   ');

    assert.equal(h.createSubmit.disabled, true);

    await h.submit();

    assert.equal(h.calls.create.length, 0);

    assert.equal(
        h.createStatus.dataset.error,
        'true'
    );
});


// 10. Successful project creation

test('project creation registers and opens the workspace', async t => {
    const h = setup(t);

    h.api.showCreateDialog();

    await h.selectDirectory();

    h.setName('  New Workspace  ');

    h.description.value =
        '  Development project  ';

    await h.submit();

    assert.equal(h.calls.create.length, 1);

    const payload = h.calls.create[0];

    assert.equal(payload.name, 'New Workspace');

    assert.equal(
        payload.rootPath,
        '/projects/new-project'
    );

    assert.equal(
        payload.description,
        'Development project'
    );

    assert.deepEqual(
        h.calls.navigate,
        [PROJECT_C]
    );

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_C
    );

    assert.equal(h.createDialog.open, false);
});


// 11. Duplicate registration race

test('duplicate registration response requires directory reselection', async t => {
    const h = setup(t);

    h.bridge.createProject = async () =>
        failure(
            'Project already exists.',
            'PROJECT_ALREADY_EXISTS'
        );

    h.api.showCreateDialog();

    await h.selectDirectory();

    await h.submit();

    assert.equal(h.directory.value, '');
    assert.equal(h.createSubmit.disabled, true);

    assert.match(
        h.createStatus.textContent,
        /Select the directory again/
    );

    assert.equal(h.calls.navigate.length, 0);
});


// 12. Creation succeeds but navigation fails

test('registered project survives failed workspace initialization', async t => {
    const h = setup(t, {
        activeProjectId: PROJECT_A
    });

    h.view.openProjectWorkspace =
        async () => false;

    h.api.showCreateDialog();

    await h.selectDirectory();

    await h.submit();

    assert.equal(h.calls.create.length, 1);

    assert.equal(
        h.projects.some(
            project => project.id === PROJECT_C
        ),
        true
    );

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_A
    );

    assert.equal(h.duplicateNotice.hidden, false);
    assert.equal(h.createSubmit.disabled, true);

    assert.match(
        h.createStatus.textContent,
        /Project registered/
    );

    assert.deepEqual(h.calls.open, [PROJECT_A]);
});


// 13. Registered project listing

test('open dialog lists registered projects', async t => {
    const h = setup(t);

    await h.api.showOpenDialog();

    assert.equal(h.openDialog.open, true);
    assert.equal(h.calls.list, 1);
    assert.equal(h.registeredItems().length, 2);

    assert.match(
        h.projectList.textContent,
        /Frontend/
    );

    assert.match(
        h.projectList.textContent,
        /Backend/
    );

    assert.equal(h.openStatus.hidden, true);
});


// 14. Project search

test('project search matches names paths and descriptions', async t => {
    const h = setup(t);

    await h.api.showOpenDialog();

    h.setSearch('FRONTEND');

    assert.equal(h.registeredItems().length, 1);

    h.setSearch('/projects/backend');

    assert.equal(h.registeredItems().length, 1);

    assert.match(
        h.projectList.textContent,
        /Backend/
    );

    h.setSearch('React application');

    assert.equal(h.registeredItems().length, 1);

    h.setSearch('nonexistent');

    assert.equal(h.registeredItems().length, 0);

    assert.match(
        h.projectList.textContent,
        /No projects match your search/
    );

    h.setSearch('');

    assert.equal(h.registeredItems().length, 2);
});


// 15. Safe project rendering

test('registered project names are rendered as text', async t => {
    const h = setup(t);

    const name = '<img src=x onerror=alert(1)>';

    h.projects[0].name = name;

    await h.api.showOpenDialog();

    assert.equal(
        h.registeredItems()[0]
            .querySelector('.registered-project-name')
            .textContent,
        name
    );

    assert.equal(
        h.projectList.querySelectorAll('img').length,
        0
    );
});


// 16. Successful sidebar navigation

test('sidebar navigation returns true on successful opening', async t => {
    const h = setup(t);

    const opened = await h.api.openFromSidebar(
        PROJECT_A,
        h.sidebarStatus
    );

    assert.equal(opened, true);

    assert.deepEqual(h.calls.open, [PROJECT_A]);

    assert.deepEqual(
        h.calls.navigate,
        [PROJECT_A]
    );

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_A
    );
});


// 17. Backend navigation failure

test('failed backend opening returns false without changing context', async t => {
    const h = setup(t, {
        activeProjectId: PROJECT_A
    });

    h.bridge.openProject = async () =>
        failure('Project directory unavailable.');

    const opened = await h.api.openFromSidebar(
        PROJECT_B,
        h.sidebarStatus
    );

    assert.equal(opened, false);

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_A
    );

    assert.equal(h.calls.navigate.length, 0);

    assert.equal(
        h.sidebarStatus.dataset.error,
        'true'
    );
});


// 18. Restore previous project

test('failed frontend navigation restores previous project context', async t => {
    const h = setup(t, {
        activeProjectId: PROJECT_A
    });

    h.view.openProjectWorkspace =
        async () => false;

    const opened = await h.api.openFromSidebar(
        PROJECT_B,
        h.sidebarStatus
    );

    assert.equal(opened, false);

    assert.deepEqual(
        h.calls.open,
        [PROJECT_B, PROJECT_A]
    );

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_A
    );

    assert.equal(
        h.sidebarStatus.dataset.error,
        'true'
    );

    assert.equal(h.createButton.disabled, false);
});


// 19. Restore general workspace

test('failed navigation from general mode clears backend project context', async t => {
    const h = setup(t);

    h.view.openProjectWorkspace =
        async () => false;

    const opened = await h.api.openFromSidebar(
        PROJECT_A,
        h.sidebarStatus
    );

    assert.equal(opened, false);

    assert.equal(h.calls.close, 1);

    assert.equal(
        h.getActiveProjectId(),
        null
    );
});


// 20. Reopening active project failure

test('failed reopening of active project is not reported as success', async t => {
    const h = setup(t, {
        activeProjectId: PROJECT_A
    });

    h.view.openProjectWorkspace =
        async () => false;

    const opened = await h.api.openFromSidebar(
        PROJECT_A,
        h.sidebarStatus
    );

    assert.equal(opened, false);

    assert.equal(
        h.getActiveProjectId(),
        PROJECT_A
    );

    assert.equal(
        h.sidebarStatus.dataset.error,
        'true'
    );
});


// 21. Concurrent navigation

test('project controller rejects overlapping navigation', async t => {
    const h = setup(t);

    const pending = deferred();

    h.view.openProjectWorkspace =
        () => pending.promise;

    const first = h.api.openFromSidebar(
        PROJECT_A,
        h.sidebarStatus
    );

    await flushAsync();

    const second = await h.api.openFromSidebar(
        PROJECT_B,
        h.sidebarStatus
    );

    assert.equal(second, false);

    assert.deepEqual(
        h.calls.open,
        [PROJECT_A]
    );

    assert.equal(h.createButton.disabled, true);

    pending.resolve(true);

    assert.equal(await first, true);

    assert.equal(h.createButton.disabled, false);
});


// 22. Dialog cancellation during operations

test('busy project dialog prevents cancellation', async t => {
    const h = setup(t);

    const pending = deferred();

    h.bridge.selectDirectory =
        () => pending.promise;

    h.api.showCreateDialog();

    h.browse.click();

    const cancel = new FixtureEvent('cancel');

    h.createDialog.dispatchEvent(cancel);

    assert.equal(cancel.defaultPrevented, true);

    pending.resolve(success(null));

    await flushAsync();

    const idleCancel = new FixtureEvent('cancel');

    h.createDialog.dispatchEvent(idleCancel);

    assert.equal(
        idleCancel.defaultPrevented,
        false
    );
});


// 23. Dialog close actions

test('project dialogs can be closed when idle', async t => {
    const h = setup(t);

    h.api.showCreateDialog();

    h.createClose.click();

    assert.equal(h.createDialog.open, false);

    await h.api.showOpenDialog();

    h.openClose.click();

    assert.equal(h.openDialog.open, false);
});


// 24. Lifecycle cleanup

test('disposed project controller rejects further navigation', async t => {
    const h = setup(t);

    h.dispose();

    assert.equal(
        h.createButton.listenerCount('click'),
        0
    );

    assert.equal(
        h.openButton.listenerCount('click'),
        0
    );

    const opened = await h.api.openFromSidebar(
        PROJECT_A,
        h.sidebarStatus
    );

    assert.equal(opened, false);

    assert.equal(h.calls.open.length, 0);
});
