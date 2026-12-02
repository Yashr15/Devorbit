
(() => {
  'use strict';

  const DEFAULT_MIN_WIDTH = 180;
  const DEFAULT_MIN_HEIGHT = 110;
  const DEFAULT_DIVIDER_SIZE = 6;

  function validId(id) {
    return (
      typeof id === 'string' &&
      id.length > 0
    );
  }

  function dimension(value, fallback = 0) {
    return Number.isFinite(value)
      ? Math.max(0, value)
      : fallback;
  }

  function clamp(value, min, max) {
    return Math.max(
      min,
      Math.min(value, max)
    );
  }

  class TerminalLayout {
    constructor(options = {}) {
      this.root = null;
      this.maximizedId = null;

      this.groups = new Map();
      this.activeGroupId = null;

      this.minWidth = dimension(
        options.minWidth,
        DEFAULT_MIN_WIDTH
      );

      this.minHeight = dimension(
        options.minHeight,
        DEFAULT_MIN_HEIGHT
      );

      this.dividerSize = dimension(
        options.dividerSize,
        DEFAULT_DIVIDER_SIZE
      );

      this.nextId = 1;
    }

    createId(prefix) {
      return `${prefix}-${this.nextId++}`;
    }

    leaf(id) {
      return {
        type: 'terminal',
        id
      };
    }

    collect(node = this.root) {
      if (!node) {
        return [];
      }

      if (node.type === 'terminal') {
        return [node.id];
      }

      return [
        ...this.collect(node.first),
        ...this.collect(node.second)
      ];
    }

    contains(id, node = this.root) {
      if (!node) {
        return false;
      }

      if (node.type === 'terminal') {
        return node.id === id;
      }

      return (
        this.contains(id, node.first) ||
        this.contains(id, node.second)
      );
    }

    findGroup(id) {
      for (const group of this.groups.values()) {
        if (this.contains(id, group.root)) {
          return group;
        }
      }

      return null;
    }

    getGroupIds() {
      return Array.from(
        this.groups.keys()
      );
    }

    getAllTerminalIds() {
      return Array.from(
        this.groups.values()
      ).flatMap(
        group => this.collect(group.root)
      );
    }

    getGroups() {
      return Array.from(
        this.groups.values()
      ).map(group => ({
        id: group.id,

        terminalIds:
          this.collect(group.root),

        active:
          group.id === this.activeGroupId
      }));
    }

    syncActiveGroup() {
      const group = this.groups.get(
        this.activeGroupId
      );

      if (group) {
        group.root = this.root;

        group.maximizedId =
          this.maximizedId;
      }
    }

    activateGroup(groupId) {
      const group =
        this.groups.get(groupId);

      if (!group) {
        return false;
      }

      this.syncActiveGroup();

      this.activeGroupId = group.id;

      this.root = group.root;

      this.maximizedId =
        group.maximizedId || null;

      return true;
    }

    add(id, activate = true) {
      if (
        !validId(id) ||
        this.findGroup(id)
      ) {
        return false;
      }

      const group = {
        id: this.createId('group'),

        root: this.leaf(id),

        maximizedId: null
      };

      this.groups.set(
        group.id,
        group
      );

      if (
        activate ||
        !this.activeGroupId
      ) {
        this.activateGroup(group.id);
      }

      return true;
    }

    activate(id) {
      const group =
        this.findGroup(id);

      if (!group) {
        return false;
      }

      this.activateGroup(group.id);

      if (this.maximizedId) {
        this.maximizedId = id;
      }

      this.syncActiveGroup();

      return true;
    }

    showSingle(id) {
      // Compatibility method:
      // select an existing layout instead
      // of destroying its split tree.

      if (!validId(id)) {
        this.syncActiveGroup();

        this.root = null;
        this.maximizedId = null;
        this.activeGroupId = null;

        return false;
      }

      if (this.findGroup(id)) {
        return this.activate(id);
      }

      return this.add(id);
    }

    replace(node, id, replacement) {
      if (!node) {
        return null;
      }

      if (node.type === 'terminal') {
        return node.id === id
          ? replacement
          : node;
      }

      return {
        ...node,

        first: this.replace(
          node.first,
          id,
          replacement
        ),

        second: this.replace(
          node.second,
          id,
          replacement
        )
      };
    }

    removeNode(node, id) {
      if (!node) {
        return null;
      }

      if (node.type === 'terminal') {
        return node.id === id
          ? null
          : node;
      }

      const first = this.removeNode(
        node.first,
        id
      );

      const second = this.removeNode(
        node.second,
        id
      );

      if (!first) {
        return second;
      }

      if (!second) {
        return first;
      }

      return {
        ...node,
        first,
        second
      };
    }

    split(
      sourceId,
      newId,
      direction,
      placement = 'after'
    ) {
      if (
        direction !== 'vertical' &&
        direction !== 'horizontal'
      ) {
        return false;
      }

      if (
        placement !== 'before' &&
        placement !== 'after'
      ) {
        return false;
      }

      const side =
        direction === 'vertical'

          ? (
              placement === 'before'
                ? 'left'
                : 'right'
            )

          : (
              placement === 'before'
                ? 'top'
                : 'bottom'
            );

      return this.move(
        newId,
        sourceId,
        side
      );
    }

    move(id, targetId, side) {
      if (
        !validId(id) ||
        !validId(targetId) ||
        id === targetId ||
        ![
          'left',
          'right',
          'top',
          'bottom'
        ].includes(side)
      ) {
        return false;
      }

      this.syncActiveGroup();

      const targetGroup =
        this.findGroup(targetId);

      if (!targetGroup) {
        return false;
      }

      const sourceGroup =
        this.findGroup(id);

      // Detach an existing pane without
      // closing its terminal session.

      if (sourceGroup) {
        sourceGroup.root =
          this.removeNode(
            sourceGroup.root,
            id
          );

        if (
          sourceGroup.maximizedId === id ||
          this.collect(
            sourceGroup.root
          ).length < 2
        ) {
          sourceGroup.maximizedId = null;
        }

        if (!sourceGroup.root) {
          this.groups.delete(
            sourceGroup.id
          );
        }
      }

      const vertical =
        side === 'left' ||
        side === 'right';

      const before =
        side === 'left' ||
        side === 'top';

      const branch = {
        type: 'split',

        id: this.createId('split'),

        direction:
          vertical
            ? 'vertical'
            : 'horizontal',

        ratio: 0.5,

        first: this.leaf(
          before ? id : targetId
        ),

        second: this.leaf(
          before ? targetId : id
        )
      };

      targetGroup.root =
        this.replace(
          targetGroup.root,
          targetId,
          branch
        );

      targetGroup.maximizedId = null;

      // The groups were modified directly.
      // Clear the previous active reference
      // before loading the updated tree.

      this.activeGroupId = null;
      this.root = null;
      this.maximizedId = null;

      return this.activateGroup(
        targetGroup.id
      );
    }

    detach(id) {
      this.syncActiveGroup();

      const group = this.findGroup(id);

      if (!group) {
        return false;
      }

      if (
        this.collect(group.root).length === 1
      ) {
        return this.activate(id);
      }

      group.root = this.removeNode(
        group.root,
        id
      );

      group.maximizedId = null;

      if (
        this.activeGroupId === group.id
      ) {
        this.root = group.root;
        this.maximizedId = null;
      }

      return this.add(id);
    }

    remove(id) {
      this.syncActiveGroup();

      const group =
        this.findGroup(id);

      if (!group) {
        return false;
      }

      group.root = this.removeNode(
        group.root,
        id
      );

      if (
        group.maximizedId === id ||
        this.collect(group.root).length < 2
      ) {
        group.maximizedId = null;
      }

      const wasActive =
        group.id === this.activeGroupId;

      if (!group.root) {
        this.groups.delete(group.id);
      }

      if (!wasActive) {
        return true;
      }

      if (group.root) {
        this.root = group.root;

        this.maximizedId =
          group.maximizedId;

        return true;
      }

      this.activeGroupId = null;
      this.root = null;
      this.maximizedId = null;

      const fallback = Array.from(
        this.groups.keys()
      ).at(-1);

      if (fallback) {
        this.activateGroup(fallback);
      }

      return true;
    }

    clear() {
      this.groups.clear();

      this.root = null;
      this.maximizedId = null;
      this.activeGroupId = null;
    }

    findBranch(id, node = this.root) {
      if (
        !node ||
        node.type !== 'split'
      ) {
        return null;
      }

      if (node.id === id) {
        return node;
      }

      return (
        this.findBranch(id, node.first) ||
        this.findBranch(id, node.second)
      );
    }

    setRatio(id, ratio) {
      const branch =
        this.findBranch(id);

      if (
        !branch ||
        !Number.isFinite(ratio)
      ) {
        return false;
      }

      branch.ratio = clamp(
        ratio,
        0.01,
        0.99
      );

      this.syncActiveGroup();

      return true;
    }

    toggleMaximize(id) {
      if (
        !this.contains(id) ||
        this.collect().length < 2
      ) {
        return false;
      }

      this.maximizedId =
        this.maximizedId === id
          ? null
          : id;

      this.syncActiveGroup();

      return true;
    }

    restore() {
      this.maximizedId = null;

      this.syncActiveGroup();
    }

    getVisibleTree() {
      if (
        this.maximizedId &&
        this.contains(this.maximizedId)
      ) {
        return this.leaf(
          this.maximizedId
        );
      }

      return this.root;
    }

    getVisibleIds() {
      return this.collect(
        this.getVisibleTree()
      );
    }

    getMinimumSize(
      node = this.root,
      dividerSize = this.dividerSize
    ) {
      if (!node) {
        return {
          width: 0,
          height: 0
        };
      }

      if (node.type === 'terminal') {
        return {
          width: this.minWidth,

          height: this.minHeight
        };
      }

      const first =
        this.getMinimumSize(
          node.first,
          dividerSize
        );

      const second =
        this.getMinimumSize(
          node.second,
          dividerSize
        );

      if (
        node.direction === 'vertical'
      ) {
        return {
          width:
            first.width +
            second.width +
            dividerSize,

          height: Math.max(
            first.height,
            second.height
          )
        };
      }

      return {
        width: Math.max(
          first.width,
          second.width
        ),

        height:
          first.height +
          second.height +
          dividerSize
      };
    }

    getRectangles(
      width,
      height,
      dividerSize = this.dividerSize
    ) {
      const panes = [];
      const dividers = [];

      const divider = dimension(
        dividerSize,
        this.dividerSize
      );

      const visit = (node, x, y, w, h) => {
        if (!node) {
          return;
        }

        if (node.type === 'terminal') {
          panes.push({
            id: node.id,
            x,
            y,
            width: w,
            height: h
          });

          return;
        }

        const vertical =
          node.direction === 'vertical';

        const total = vertical ? w : h;

        const actualDivider = Math.min(
          divider,
          total
        );

        const available = Math.max(
          0,
          total - actualDivider
        );

        const firstMinimum =
          this.getMinimumSize(
            node.first,
            divider
          );

        const secondMinimum =
          this.getMinimumSize(
            node.second,
            divider
          );

        const firstMin = vertical
          ? firstMinimum.width
          : firstMinimum.height;

        const secondMin = vertical
          ? secondMinimum.width
          : secondMinimum.height;

        const required =
          firstMin + secondMin;

        const constrained =
          available < required;

        let firstSize;
        let minRatio;
        let maxRatio;

        if (constrained) {
          // Preserve every pane when the
          // viewport cannot fit minimum sizes.

          const proportion =
            required > 0

              ? firstMin / required

              : 0.5;

          firstSize =
            available * proportion;

          minRatio = proportion;
          maxRatio = proportion;

        } else {
          firstSize = clamp(
            available * node.ratio,

            firstMin,

            available - secondMin
          );

          minRatio =
            available > 0
              ? firstMin / available
              : 0;

          maxRatio =
            available > 0
              ? 1 - secondMin / available
              : 1;
        }

        const secondSize = Math.max(
          0,
          available - firstSize
        );

        const metadata = {
          id: node.id,

          direction: node.direction,

          origin: vertical ? x : y,

          available,

          minRatio,
          maxRatio,

          constrained,

          ratio:
            available > 0

              ? firstSize / available

              : 0.5
        };

        if (vertical) {
          visit(
            node.first,
            x,
            y,
            firstSize,
            h
          );

          dividers.push({
            ...metadata,

            x: x + firstSize,
            y,

            width: actualDivider,
            height: h
          });

          visit(
            node.second,

            x +
              firstSize +
              actualDivider,

            y,

            secondSize,
            h
          );

        } else {
          visit(
            node.first,
            x,
            y,
            w,
            firstSize
          );

          dividers.push({
            ...metadata,

            x,

            y: y + firstSize,

            width: w,
            height: actualDivider
          });

          visit(
            node.second,

            x,

            y +
              firstSize +
              actualDivider,

            w,
            secondSize
          );
        }
      };

      const visibleTree =
        this.getVisibleTree();

      const safeWidth = dimension(width);

      const safeHeight = dimension(height);

      visit(
        visibleTree,
        0,
        0,
        safeWidth,
        safeHeight
      );

      const minimum =
        this.getMinimumSize(
          visibleTree,
          divider
        );

      return {
        panes,
        dividers,

        minimum,

        constrained:
          safeWidth < minimum.width ||
          safeHeight < minimum.height
      };
    }
  }

  // Browser integration.

  if (typeof window !== 'undefined') {
    window.DevOrbitTerminalLayout =
      TerminalLayout;
  }

  // Node.js integration for automated tests.

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = TerminalLayout;
  }
})();
