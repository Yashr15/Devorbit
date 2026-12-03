
'use strict';

const test = require('node:test');

const assert = require(
  'node:assert/strict'
);

const {
  randomUUID
} = require('node:crypto');

const Layout = require(
  '../scripts/terminal-layout'
);

const TerminalWorkspaces = require(
  '../scripts/terminal-workspaces'
);

function createManager() {
  return new TerminalWorkspaces(
    Layout
  );
}

test('general workspace is active initially', () => {
  const manager = createManager();

  assert.equal(
    manager.getActiveProjectId(),
    null
  );

  assert.equal(
    manager.getSessionCount(),
    0
  );
});

test('standalone terminal registration', () => {
  const manager = createManager();

  const id = randomUUID();

  manager.register(id, null);

  assert.equal(
    manager.getOwner(id),
    null
  );

  assert.equal(
    manager.getActive().activeSessionId,
    id
  );
});

test('project terminals are isolated', () => {
  const manager = createManager();

  const projectA = randomUUID();
  const projectB = randomUUID();

  const terminalA = randomUUID();
  const terminalB = randomUUID();

  manager.register(
    terminalA,
    projectA
  );

  manager.register(
    terminalB,
    projectB
  );

  manager.activate(projectA);

  assert.deepEqual(
    manager.getSessionIds(),
    [terminalA]
  );

  assert.equal(
    manager.belongsToActive(terminalB),
    false
  );

  manager.activate(projectB);

  assert.deepEqual(
    manager.getSessionIds(),
    [terminalB]
  );
});

test('general and project terminals remain separate', () => {
  const manager = createManager();

  const general = randomUUID();
  const project = randomUUID();
  const terminal = randomUUID();

  manager.register(general, null);

  manager.register(
    terminal,
    project
  );

  assert.deepEqual(
    manager.getSessionIds(),
    [general]
  );

  manager.activate(project);

  assert.deepEqual(
    manager.getSessionIds(),
    [terminal]
  );

  manager.activate(null);

  assert.deepEqual(
    manager.getSessionIds(),
    [general]
  );
});

test('recursive layouts survive workspace switching', () => {
  const manager = createManager();

  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(first, project);
  manager.register(second, project);
  manager.register(third, project);

  const workspace =
    manager.activate(project);

  assert.equal(
    workspace.layout.split(
      first,
      second,
      'vertical'
    ),
    true
  );

  assert.equal(
    workspace.layout.split(
      second,
      third,
      'horizontal'
    ),
    true
  );

  const originalTree =
    JSON.stringify(
      workspace.layout.root
    );

  manager.activate(null);

  manager.activate(project);

  assert.equal(
    JSON.stringify(
      manager.getActive().layout.root
    ),
    originalTree
  );
});

test('active terminal is preserved per workspace', () => {
  const manager = createManager();

  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();

  manager.register(first, project);
  manager.register(second, project);

  manager.activate(project);

  manager.select(second);

  manager.activate(null);

  manager.activate(project);

  assert.equal(
    manager.getActive().activeSessionId,
    second
  );
});

test('cross-workspace selection is rejected', () => {
  const manager = createManager();

  const project = randomUUID();
  const terminal = randomUUID();

  manager.register(
    terminal,
    project
  );

  assert.equal(
    manager.select(terminal),
    false
  );
});

test('duplicate registration is idempotent', () => {
  const manager = createManager();

  const terminal = randomUUID();

  manager.register(terminal, null);
  manager.register(terminal, null);

  assert.equal(
    manager.getSessionCount(),
    1
  );
});

test('terminal ownership cannot be reassigned', () => {
  const manager = createManager();

  const terminal = randomUUID();

  manager.register(terminal, null);

  assert.throws(() => {
    manager.register(
      terminal,
      randomUUID()
    );
  });
});

test('hidden workspace terminal removal is isolated', () => {
  const manager = createManager();

  const project = randomUUID();

  const general = randomUUID();
  const hidden = randomUUID();

  manager.register(general, null);
  manager.register(hidden, project);

  manager.remove(hidden);

  assert.deepEqual(
    manager.getSessionIds(),
    [general]
  );

  assert.equal(
    manager.getSessionCount(project),
    0
  );
});

test('removing selected terminal chooses a local fallback', () => {
  const manager = createManager();

  const first = randomUUID();
  const second = randomUUID();

  manager.register(first, null);
  manager.register(second, null);

  manager.select(second);

  manager.remove(second);

  assert.equal(
    manager.getActive().activeSessionId,
    first
  );
});

test('global terminal count includes hidden workspaces', () => {
  const manager = createManager();

  manager.register(
    randomUUID(),
    null
  );

  manager.register(
    randomUUID(),
    randomUUID()
  );

  assert.equal(
    manager.getSessionCount(),
    1
  );

  assert.equal(
    manager.getTotalSessionCount(),
    2
  );
});

test('invalid workspace IDs are rejected', () => {
  const manager = createManager();

  assert.throws(() => {
    manager.activate('invalid');
  });

  assert.throws(() => {
    manager.activate(undefined);
  });
});

test('clearing resets all workspace state', () => {
  const manager = createManager();

  const project = randomUUID();

  manager.register(
    randomUUID(),
    project
  );

  manager.activate(project);

  manager.clear();

  assert.equal(
    manager.getTotalSessionCount(),
    0
  );

  assert.equal(
    manager.getActiveProjectId(),
    null
  );
});



test('nested split structure contains every registered terminal', () => {
  const manager = createManager();
  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(first, project);
  manager.register(second, project);
  manager.register(third, project);

  const { layout } = manager.activate(project);

  assert.equal(
    layout.split(first, second, 'vertical'),
    true
  );

  assert.equal(
    layout.split(second, third, 'horizontal'),
    true
  );

  assert.equal(layout.root.type, 'split');
  assert.equal(layout.root.direction, 'vertical');

  assert.equal(layout.root.first.id, first);

  assert.equal(
    layout.root.second.type,
    'split'
  );

  assert.equal(
    layout.root.second.direction,
    'horizontal'
  );

  assert.equal(
    layout.root.second.first.id,
    second
  );

  assert.equal(
    layout.root.second.second.id,
    third
  );

  assert.deepEqual(
    layout.getVisibleIds(),
    [first, second, third]
  );

  assert.equal(
    layout.getGroupIds().length,
    1
  );
});


test('divider ratios survive workspace switching', () => {
  const manager = createManager();
  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();

  manager.register(first, project);
  manager.register(second, project);

  const { layout } = manager.activate(project);

  assert.equal(
    layout.split(first, second, 'vertical'),
    true
  );

  const branchId = layout.root.id;

  assert.equal(
    layout.setRatio(branchId, 0.65),
    true
  );

  manager.activate(null);
  manager.activate(project);

  assert.equal(
    manager.getActive().layout.root.ratio,
    0.65
  );
});


test('maximized pane survives workspace switching', () => {
  const manager = createManager();
  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();

  manager.register(first, project);
  manager.register(second, project);

  const { layout } = manager.activate(project);

  assert.equal(
    layout.split(first, second, 'vertical'),
    true
  );

  assert.equal(manager.select(second), true);

  assert.equal(
    layout.toggleMaximize(second),
    true
  );

  manager.activate(null);
  manager.activate(project);

  assert.equal(
    manager.getActive().layout.maximizedId,
    second
  );

  assert.deepEqual(
    manager.getActive().layout.getVisibleIds(),
    [second]
  );

  layout.restore();

  assert.deepEqual(
    layout.getVisibleIds(),
    [first, second]
  );
});


test('workspace tab ordering remains independent', () => {
  const manager = createManager();

  const projectA = randomUUID();
  const projectB = randomUUID();

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(first, projectA);
  manager.register(second, projectA);
  manager.register(third, projectB);

  const workspaceA =
    manager.activate(projectA);

  // Simulate a controller tab reorder.

  workspaceA.tabOrder.splice(
    0,
    2,
    second,
    first
  );

  manager.activate(projectB);

  assert.deepEqual(
    manager.getSessionIds(),
    [third]
  );

  manager.activate(projectA);

  assert.deepEqual(
    manager.getSessionIds(),
    [second, first]
  );
});


test('workspace geometry survives switching', () => {
  const manager = createManager();
  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(first, project);
  manager.register(second, project);
  manager.register(third, project);

  const { layout } = manager.activate(project);

  assert.equal(
    layout.split(first, second, 'vertical'),
    true
  );

  assert.equal(
    layout.split(second, third, 'horizontal'),
    true
  );

  assert.equal(
    layout.setRatio(layout.root.id, 0.6),
    true
  );

  const original = layout.getRectangles(
    1200,
    800
  );

  assert.equal(original.panes.length, 3);
  assert.equal(original.dividers.length, 2);

  assert.equal(original.constrained, false);

  for (const pane of original.panes) {
    assert.ok(pane.width > 0);
    assert.ok(pane.height > 0);
  }

  manager.activate(null);
  manager.activate(project);

  const restored =
    manager.getActive().layout.getRectangles(
      1200,
      800
    );

  assert.deepEqual(restored, original);
});


test('inactive layout groups survive workspace switching', () => {
  const manager = createManager();
  const project = randomUUID();

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(first, project);
  manager.register(second, project);
  manager.register(third, project);

  const { layout } = manager.activate(project);

  assert.equal(
    layout.split(first, second, 'vertical'),
    true
  );

  assert.equal(manager.select(third), true);

  assert.equal(
    layout.getGroupIds().length,
    2
  );

  assert.deepEqual(
    layout.getVisibleIds(),
    [third]
  );

  const originalGroups = layout.getGroups();

  manager.activate(null);
  manager.activate(project);

  assert.deepEqual(
    manager.getActive().layout.getGroups(),
    originalGroups
  );

  assert.equal(manager.select(first), true);

  assert.deepEqual(
    layout.getVisibleIds(),
    [first, second]
  );

  assert.deepEqual(
    new Set(layout.getAllTerminalIds()),
    new Set([first, second, third])
  );
});


test('closing selected hidden terminal preserves active workspace', () => {
  const manager = createManager();

  const project = randomUUID();

  const general = randomUUID();
  const first = randomUUID();
  const second = randomUUID();

  manager.register(general, null);
  manager.register(first, project);
  manager.register(second, project);

  manager.activate(project);

  assert.equal(manager.select(second), true);

  manager.activate(null);

  assert.equal(manager.select(general), true);

  assert.equal(manager.remove(second), true);

  assert.equal(
    manager.getActiveProjectId(),
    null
  );

  assert.equal(
    manager.getActive().activeSessionId,
    general
  );

  manager.activate(project);

  assert.equal(
    manager.getActive().activeSessionId,
    first
  );

  assert.deepEqual(
    manager.getSessionIds(),
    [first]
  );

  assert.equal(
    manager.getOwner(second),
    undefined
  );
});


test('repeated workspace switching preserves all session ownership', () => {
  const manager = createManager();

  const projectA = randomUUID();
  const projectB = randomUUID();

  const general = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();

  manager.register(general, null);
  manager.register(first, projectA);
  manager.register(second, projectA);
  manager.register(third, projectB);

  const workspaceA =
    manager.activate(projectA);

  assert.equal(
    workspaceA.layout.split(
      first,
      second,
      'vertical'
    ),
    true
  );

  assert.equal(manager.select(second), true);

  const originalTree =
    JSON.stringify(workspaceA.layout.root);

  for (let i = 0; i < 50; i++) {
    manager.activate(null);

    assert.deepEqual(
      manager.getSessionIds(),
      [general]
    );

    manager.activate(projectB);

    assert.deepEqual(
      manager.getSessionIds(),
      [third]
    );

    manager.activate(projectA);

    assert.deepEqual(
      manager.getSessionIds(),
      [first, second]
    );

    assert.equal(
      manager.getActive().activeSessionId,
      second
    );

    assert.equal(
      JSON.stringify(
        manager.getActive().layout.root
      ),
      originalTree
    );
  }

  assert.equal(
    manager.getTotalSessionCount(),
    4
  );

  assert.equal(manager.getOwner(general), null);
  assert.equal(manager.getOwner(first), projectA);
  assert.equal(manager.getOwner(second), projectA);
  assert.equal(manager.getOwner(third), projectB);
});
