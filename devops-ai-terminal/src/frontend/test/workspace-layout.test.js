
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    createEnvironment,
    FixtureEvent,
    deferred,
    flushAsync,
    success
} = require('./helpers/dom-fixture');

function createHarness(options = {}) {
    const statusListeners = new Set();

    const ai = {
        async getStatus() {
            return success({
                automaticAnalysis: true
            });
        },

        onStatusChanged(callback) {
            statusListeners.add(callback);

            return () =>
                statusListeners.delete(callback);
        }
    };

    if (options.getStatus) {
        ai.getStatus = options.getStatus;
    }

    const env = createEnvironment({
        devorbitAI: ai
    });

    const document = env.document;

    const workspace = document.addElement(
        'workspace'
    );

    workspace.clientWidth =
        options.width ?? 1280;

    const sidebar = document.addElement(
        'project-sidebar',
        'aside',
        workspace
    );

    sidebar.offsetWidth =
        options.sidebarWidth ?? 220;

    sidebar.clientWidth = sidebar.offsetWidth;
    sidebar.hidden = sidebar.offsetWidth === 0;

    const terminal = document.addElement(
        'terminal-pane',
        'div',
        workspace
    );

    const divider = document.addElement(
        'workspace-divider',
        'div',
        workspace
    );

    divider.offsetWidth = 5;

    const assistant = document.addElement(
        'assistant-pane',
        'aside',
        workspace
    );

    const toggle = document.addElement(
        'toggle-assistant',
        'button'
    );

    const close = document.addElement(
        'close-assistant',
        'button',
        assistant
    );

    const toolbarStatus = document.addElement(
        'toolbar-ai-status',
        'span'
    );

    function getWidth() {
        return parseFloat(
            workspace.style.getPropertyValue(
                '--assistant-width'
            )
        ) || 0;
    }

    // Simulate browser geometry using the CSS width
    // produced by the actual layout controller.

    assistant.getBoundingClientRect = () => {
        const width = assistant.hidden
            ? 0
            : getWidth();

        return {
            x: 0,
            y: 0,
            left: 0,
            right: width,
            top: 0,
            bottom: 600,
            width,
            height: 600
        };
    };

    env.loadScript('workspace-layout.js');

    const api = env.window.DevOrbitWorkspaceLayout;

    function resize(width) {
        workspace.clientWidth = width;

        for (const observer of env.resizeObservers) {
            observer.trigger();
        }
    }

    function setSidebarWidth(width) {
        sidebar.offsetWidth = width;
        sidebar.clientWidth = width;
        sidebar.hidden = width === 0;

        workspace.classList.toggle(
            'sidebar-hidden',
            width === 0
        );

        env.window.dispatchEvent(
            new FixtureEvent(
                'devorbit:workspace-layout-changed'
            )
        );
    }

    function pressKey(key, shiftKey = false) {
        const event = new FixtureEvent(
            'keydown',
            { key, shiftKey }
        );

        divider.dispatchEvent(event);

        return event;
    }

    function pointer(type, options = {}) {
        const event = new FixtureEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: 800,
            ...options
        });

        divider.dispatchEvent(event);

        return event;
    }

    function publishStatus(status) {
        for (const callback of statusListeners) {
            callback(status);
        }
    }

    return {
        ...env,
        api,
        ai,
        workspace,
        sidebar,
        terminal,
        divider,
        assistant,
        toggle,
        close,
        toolbarStatus,
        statusListeners,
        getWidth,
        resize,
        setSidebarWidth,
        pressKey,
        pointer,
        publishStatus
    };
}

function setup(t, options = {}) {
    const h = createHarness(options);

    t.after(() => h.dispose());

    return h;
}


// 1. Default layout

test('workspace initializes with default assistant width', t => {
    const h = setup(t);

    assert.equal(h.getWidth(), 420);
    assert.equal(h.assistant.hidden, false);
    assert.equal(h.divider.hidden, false);

    assert.equal(
        h.api.isAssistantVisible(),
        true
    );

    assert.equal(
        h.divider.getAttribute('aria-valuenow'),
        '420'
    );
});


// 2. Sidebar-aware width limits

test('assistant width respects available space beside sidebar', t => {
    const h = setup(t, {
        width: 800,
        sidebarWidth: 170
    });

    h.pressKey('End');

    const remainingTerminalWidth =
        h.workspace.clientWidth -
        h.sidebar.offsetWidth -
        h.divider.offsetWidth -
        h.getWidth();

    assert.ok(
        remainingTerminalWidth >= 240
    );

    assert.ok(h.getWidth() <= 385);

    assert.equal(
        Number(
            h.divider.getAttribute('aria-valuemax')
        ),
        h.getWidth()
    );
});


// 3. Sidebar collapse

test('collapsing sidebar increases available assistant width', t => {
    const h = setup(t, {
        width: 800,
        sidebarWidth: 170
    });

    const previousMax = Number(
        h.divider.getAttribute('aria-valuemax')
    );

    h.setSidebarWidth(0);

    const newMax = Number(
        h.divider.getAttribute('aria-valuemax')
    );

    assert.ok(newMax > previousMax);

    h.pressKey('End');

    assert.equal(h.getWidth(), newMax);
});


// 4. Sidebar expansion

test('expanding sidebar clamps assistant width safely', t => {
    const h = setup(t, {
        width: 800,
        sidebarWidth: 0
    });

    h.pressKey('End');

    const previousWidth = h.getWidth();

    h.setSidebarWidth(170);

    assert.ok(
        h.getWidth() < previousWidth
    );

    assert.ok(
        800 - 170 - 5 - h.getWidth() >= 240
    );
});


// 5. Preferred width preservation

test('preferred assistant width survives temporary window shrinking', t => {
    const h = setup(t);

    h.pressKey('ArrowLeft', true);
    h.pressKey('ArrowLeft', true);

    assert.equal(h.getWidth(), 520);

    h.resize(800);

    assert.ok(h.getWidth() < 520);

    h.resize(1280);

    assert.equal(h.getWidth(), 520);
});


// 6. Preferred width across sidebar changes

test('preferred width returns when sidebar is collapsed again', t => {
    const h = setup(t, {
        width: 800,
        sidebarWidth: 0
    });

    h.pressKey('End');

    const preferred = h.getWidth();

    h.setSidebarWidth(170);

    assert.ok(h.getWidth() < preferred);

    h.setSidebarWidth(0);

    assert.equal(h.getWidth(), preferred);
});


// 7. Assistant visibility

test('assistant toggle hides panel and divider together', t => {
    const h = setup(t);

    h.toggle.click();

    assert.equal(h.assistant.hidden, true);
    assert.equal(h.divider.hidden, true);

    assert.equal(
        h.workspace.classList.contains(
            'assistant-hidden'
        ),
        true
    );

    assert.equal(
        h.toggle.getAttribute('aria-expanded'),
        'false'
    );

    assert.equal(
        h.api.isAssistantVisible(),
        false
    );

    assert.equal(
        h.document.activeElement,
        h.toggle
    );

    h.toggle.click();

    assert.equal(h.assistant.hidden, false);
    assert.equal(h.divider.hidden, false);

    assert.equal(
        h.toggle.getAttribute('aria-expanded'),
        'true'
    );
});


// 8. Close assistant

test('assistant close button leaves terminal visible', t => {
    const h = setup(t);

    h.close.click();

    assert.equal(h.assistant.hidden, true);
    assert.equal(h.terminal.hidden, false);
    assert.equal(h.sidebar.hidden, false);
});


// 9. Public visibility controls

test('public workspace controls manage assistant visibility', t => {
    const h = setup(t);

    h.api.hideAssistant();

    assert.equal(
        h.api.isAssistantVisible(),
        false
    );

    h.api.showAssistant();

    assert.equal(
        h.api.isAssistantVisible(),
        true
    );

    h.api.toggleAssistant();

    assert.equal(
        h.api.isAssistantVisible(),
        false
    );
});


// 10. Keyboard resizing

test('arrow keys resize assistant by twenty pixels', t => {
    const h = setup(t);

    const left = h.pressKey('ArrowLeft');

    assert.equal(left.defaultPrevented, true);
    assert.equal(h.getWidth(), 440);

    h.pressKey('ArrowRight');

    assert.equal(h.getWidth(), 420);
});


// 11. Accelerated keyboard resizing

test('shift arrow keys resize assistant by fifty pixels', t => {
    const h = setup(t);

    h.pressKey('ArrowLeft', true);

    assert.equal(h.getWidth(), 470);

    h.pressKey('ArrowRight', true);

    assert.equal(h.getWidth(), 420);
});


// 12. Keyboard width boundaries

test('Home and End select minimum and maximum widths', t => {
    const h = setup(t);

    h.pressKey('Home');

    assert.equal(h.getWidth(), 260);

    h.pressKey('ArrowRight');

    assert.equal(h.getWidth(), 260);

    h.pressKey('End');

    const maximum = Number(
        h.divider.getAttribute('aria-valuemax')
    );

    assert.equal(h.getWidth(), maximum);

    h.pressKey('ArrowLeft');

    assert.equal(h.getWidth(), maximum);
});


// 13. Unrelated keyboard input

test('unrelated keys do not resize assistant', t => {
    const h = setup(t);

    const event = h.pressKey('Enter');

    assert.equal(event.defaultPrevented, false);
    assert.equal(h.getWidth(), 420);
});


// 14. Hidden assistant keyboard protection

test('hidden assistant ignores keyboard resizing', t => {
    const h = setup(t);

    h.api.hideAssistant();

    const event = h.pressKey('ArrowLeft');

    assert.equal(event.defaultPrevented, false);

    h.api.showAssistant();

    assert.equal(h.getWidth(), 420);
});


// 15. Pointer resizing

test('pointer dragging resizes assistant and releases capture', t => {
    const h = setup(t);

    const down = h.pointer('pointerdown');

    assert.equal(down.defaultPrevented, true);

    assert.equal(
        h.divider.hasPointerCapture(1),
        true
    );

    assert.equal(
        h.workspace.classList.contains('resizing'),
        true
    );

    h.pointer('pointermove', {
        clientX: 750
    });

    assert.equal(h.getWidth(), 470);

    h.pointer('pointerup');

    assert.equal(
        h.divider.hasPointerCapture(1),
        false
    );

    assert.equal(
        h.workspace.classList.contains('resizing'),
        false
    );

    assert.equal(
        h.document.body.classList.contains(
            'workspace-resizing'
        ),
        false
    );
});


// 16. Non-primary pointer protection

test('non-primary mouse button cannot begin resizing', t => {
    const h = setup(t);

    const event = h.pointer('pointerdown', {
        button: 2
    });

    assert.equal(event.defaultPrevented, false);

    assert.equal(
        h.divider.hasPointerCapture(1),
        false
    );

    h.pointer('pointermove', {
        clientX: 600
    });

    assert.equal(h.getWidth(), 420);
});


// 17. Independent pointer protection

test('unrelated pointer cannot interfere with active resize', t => {
    const h = setup(t);

    h.pointer('pointerdown');

    h.pointer('pointermove', {
        pointerId: 2,
        clientX: 500
    });

    assert.equal(h.getWidth(), 420);

    h.pointer('pointerup', {
        pointerId: 2
    });

    assert.equal(
        h.divider.hasPointerCapture(1),
        true
    );

    h.pointer('pointermove', {
        clientX: 770
    });

    assert.equal(h.getWidth(), 450);

    h.pointer('pointerup');
});


// 18. Pointer cancellation

test('pointer cancellation clears resizing state', t => {
    const h = setup(t);

    h.pointer('pointerdown');

    h.pointer('pointercancel');

    assert.equal(
        h.divider.hasPointerCapture(1),
        false
    );

    assert.equal(
        h.workspace.classList.contains('resizing'),
        false
    );

    h.pointer('pointermove', {
        clientX: 500
    });

    assert.equal(h.getWidth(), 420);
});


// 19. Lost pointer capture

test('lost pointer capture clears resizing classes', t => {
    const h = setup(t);

    h.pointer('pointerdown');

    h.divider.releasePointerCapture(1);

    h.pointer('lostpointercapture');

    assert.equal(
        h.workspace.classList.contains('resizing'),
        false
    );

    assert.equal(
        h.document.body.classList.contains(
            'workspace-resizing'
        ),
        false
    );
});


// 20. Hide during active resizing

test('hiding assistant terminates active pointer resizing', t => {
    const h = setup(t);

    h.pointer('pointerdown');

    h.api.hideAssistant();

    assert.equal(
        h.divider.hasPointerCapture(1),
        false
    );

    assert.equal(
        h.workspace.classList.contains('resizing'),
        false
    );

    assert.equal(h.assistant.hidden, true);

    h.api.showAssistant();

    h.pointer('pointermove', {
        clientX: 500
    });

    assert.equal(h.getWidth(), 420);
});


// 21. Double-click width reset

test('double-click restores default assistant width', t => {
    const h = setup(t);

    h.pressKey('ArrowLeft', true);

    assert.equal(h.getWidth(), 470);

    h.divider.dispatchEvent(
        new FixtureEvent('dblclick')
    );

    assert.equal(h.getWidth(), 420);
});


// 22. Public width reset

test('public width reset restores default width', t => {
    const h = setup(t);

    h.pressKey('ArrowLeft', true);

    h.api.resetAssistantWidth();

    assert.equal(h.getWidth(), 420);
});


// 23. Backend AI status

test('toolbar displays backend automatic analysis status', async t => {
    const h = setup(t);

    await flushAsync();

    assert.equal(
        h.toolbarStatus.textContent,
        'Auto AI: On'
    );

    assert.equal(
        h.toolbarStatus.dataset.enabled,
        'true'
    );

    h.publishStatus({
        automaticAnalysis: false
    });

    assert.equal(
        h.toolbarStatus.textContent,
        'Auto AI: Off'
    );

    assert.equal(
        h.toolbarStatus.dataset.enabled,
        'false'
    );
});


// 24. Stale AI status protection

test('stale initial AI status cannot overwrite a newer event', async t => {
    const pending = deferred();

    const h = setup(t, {
        getStatus: () => pending.promise
    });

    h.publishStatus({
        automaticAnalysis: false
    });

    pending.resolve(
        success({
            automaticAnalysis: true
        })
    );

    await flushAsync();

    assert.equal(
        h.toolbarStatus.textContent,
        'Auto AI: Off'
    );
});


// 25. Unknown AI status

test('missing automatic analysis state is displayed as unknown', async t => {
    const h = setup(t, {
        getStatus: async () => success({})
    });

    await flushAsync();

    assert.equal(
        h.toolbarStatus.textContent,
        'Auto AI: Unknown'
    );

    assert.equal(
        h.toolbarStatus.dataset.enabled,
        'false'
    );
});


// 26. Lifecycle cleanup

test('workspace disposal releases listeners and observers', async t => {
    const h = setup(t);

    await flushAsync();

    assert.equal(h.statusListeners.size, 1);

    h.pointer('pointerdown');

    h.dispose();

    assert.equal(h.statusListeners.size, 0);

    assert.equal(
        h.resizeObservers[0].disconnected,
        true
    );

    assert.equal(
        h.toggle.listenerCount('click'),
        0
    );

    assert.equal(
        h.divider.listenerCount('pointerdown'),
        0
    );

    assert.equal(
        h.divider.hasPointerCapture(1),
        false
    );

    assert.equal(
        h.workspace.classList.contains('resizing'),
        false
    );

    const previousWidth = h.getWidth();

    h.resize(800);

    assert.equal(h.getWidth(), previousWidth);
});
