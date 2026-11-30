(() => {
  'use strict';

  class TerminalLayout {

    constructor() {

      this.root = null;
      this.maximizedId = null;

    }

    leaf(id) {

      return {
        type: 'terminal',
        id
      };

    }

    collect(node = this.root) {

      if (!node) return [];

      if (node.type === 'terminal') {
        return [node.id];
      }

      return [
        ...this.collect(node.first),
        ...this.collect(node.second)
      ];

    }

    contains(id) {

      return this.collect().includes(id);

    }

    showSingle(id) {

      this.root = id ? this.leaf(id) : null;

      this.maximizedId = null;

    }

    replace(node, id, replacement) {

      if (!node) return null;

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

    split(sourceId, newId, direction) {

      if (
        !sourceId ||
        !newId ||
        sourceId === newId ||
        this.contains(newId)
      ) {
        return false;
      }

      if (
        direction !== 'vertical' &&
        direction !== 'horizontal'
      ) {
        return false;
      }

      if (!this.contains(sourceId)) {
        return false;
      }

      const branch = {

        type: 'split',

        id: crypto.randomUUID(),

        direction,

        ratio: 0.5,

        first: this.leaf(sourceId),

        second: this.leaf(newId)

      };

      this.root = this.replace(
        this.root,
        sourceId,
        branch
      );

      this.maximizedId = null;

      return true;

    }

    removeNode(node, id) {

      if (!node) return null;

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

      // Collapse branches automatically
      // when one of their terminals closes.

      if (!first) return second;

      if (!second) return first;

      return {
        ...node,
        first,
        second
      };

    }

    remove(id) {

      this.root = this.removeNode(
        this.root,
        id
      );

      if (
        this.maximizedId === id ||
        this.collect().length < 2
      ) {

        this.maximizedId = null;

      }

    }

    findBranch(id, node = this.root) {

      if (!node || node.type !== 'split') {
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

      const branch = this.findBranch(id);

      if (
        !branch ||
        !Number.isFinite(ratio)
      ) {
        return false;
      }

      branch.ratio = Math.max(
        0.2,
        Math.min(ratio, 0.8)
      );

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

      return true;

    }

    restore() {

      this.maximizedId = null;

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

    getRectangles(
      width,
      height,
      dividerSize = 6
    ) {

      const panes = [];
      const dividers = [];

      function visit(node, x, y, w, h) {

        if (!node) return;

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

        const available = Math.max(
          0,
          (vertical ? w : h) -
          dividerSize
        );

        const firstSize =
          available * node.ratio;

        const secondSize =
          available - firstSize;

        if (vertical) {

          visit(
            node.first,
            x,
            y,
            firstSize,
            h
          );

          dividers.push({
            id: node.id,
            direction: node.direction,
            x: x + firstSize,
            y,
            width: dividerSize,
            height: h,
            origin: x,
            available
          });

          visit(
            node.second,
            x + firstSize + dividerSize,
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
            id: node.id,
            direction: node.direction,
            x,
            y: y + firstSize,
            width: w,
            height: dividerSize,
            origin: y,
            available
          });

          visit(
            node.second,
            x,
            y + firstSize + dividerSize,
            w,
            secondSize
          );

        }

      }

      visit(
        this.getVisibleTree(),
        0,
        0,
        Math.max(0, width),
        Math.max(0, height)
      );

      return {
        panes,
        dividers
      };

    }

  }

  window.DevOrbitTerminalLayout =
    TerminalLayout;

})();