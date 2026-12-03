
(() => {
  'use strict';

  const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  class TerminalWorkspaces {
    constructor(Layout, options = {}) {
      if (typeof Layout !== 'function') {
        throw new TypeError(
          'Terminal layout constructor is required.'
        );
      }

      this.Layout = Layout;

      this.options = {
        ...options
      };

      this.workspaces = new Map();

      this.sessionOwners = new Map();

      this.activeProjectId = null;

      this.ensure(null);
    }

    normalizeProjectId(projectId) {
      if (projectId === null) {
        return null;
      }

      if (
        typeof projectId !== 'string' ||
        !UUID_PATTERN.test(projectId)
      ) {
        throw new TypeError(
          'Invalid workspace project ID.'
        );
      }

      return projectId.toLowerCase();
    }

    ensure(projectId) {
      const id =
        this.normalizeProjectId(projectId);

      if (!this.workspaces.has(id)) {
        this.workspaces.set(id, {
          projectId: id,

          layout: new this.Layout(
            this.options
          ),

          tabOrder: [],

          activeSessionId: null
        });
      }

      return this.workspaces.get(id);
    }

    getActive() {
      return this.ensure(
        this.activeProjectId
      );
    }

    getActiveProjectId() {
      return this.activeProjectId;
    }

    activate(projectId) {
      const workspace =
        this.ensure(projectId);

      this.activeProjectId =
        workspace.projectId;

      return workspace;
    }

    getOwner(sessionId) {
      if (
        !this.sessionOwners.has(sessionId)
      ) {
        return undefined;
      }

      return this.sessionOwners.get(
        sessionId
      );
    }

    getWorkspaceForSession(sessionId) {
      const projectId =
        this.getOwner(sessionId);

      if (projectId === undefined) {
        return null;
      }

      return this.ensure(projectId);
    }

    belongsToActive(sessionId) {
      return (
        this.sessionOwners.has(sessionId) &&
        this.getOwner(sessionId) ===
          this.activeProjectId
      );
    }

    register(sessionId, projectId) {
      if (
        typeof sessionId !== 'string' ||
        !UUID_PATTERN.test(sessionId)
      ) {
        throw new TypeError(
          'Invalid terminal session ID.'
        );
      }

      const workspace =
        this.ensure(projectId);

      if (
        this.sessionOwners.has(sessionId)
      ) {
        if (
          this.getOwner(sessionId) !==
          workspace.projectId
        ) {
          throw new Error(
            'Terminal workspace ownership cannot be changed.'
          );
        }

        return workspace;
      }

      if (
        !workspace.layout.add(
          sessionId,
          false
        )
      ) {
        throw new Error(
          'Unable to register terminal layout.'
        );
      }

      workspace.tabOrder.push(
        sessionId
      );

      this.sessionOwners.set(
        sessionId,
        workspace.projectId
      );

      if (!workspace.activeSessionId) {
        workspace.activeSessionId =
          sessionId;
      }

      return workspace;
    }

    select(sessionId) {
      if (
        !this.belongsToActive(sessionId)
      ) {
        return false;
      }

      const workspace =
        this.getActive();

      if (
        !workspace.layout.activate(
          sessionId
        )
      ) {
        return false;
      }

      workspace.activeSessionId =
        sessionId;

      return true;
    }

    remove(sessionId) {
      const workspace =
        this.getWorkspaceForSession(
          sessionId
        );

      if (!workspace) {
        return false;
      }

      workspace.layout.remove(
        sessionId
      );

      const index =
        workspace.tabOrder.indexOf(
          sessionId
        );

      if (index >= 0) {
        workspace.tabOrder.splice(
          index,
          1
        );
      }

      this.sessionOwners.delete(
        sessionId
      );

      if (
        workspace.activeSessionId ===
        sessionId
      ) {
        workspace.activeSessionId =
          workspace.layout.getVisibleIds()[0] ||
          workspace.tabOrder[0] ||
          null;

        if (workspace.activeSessionId) {
          workspace.layout.activate(
            workspace.activeSessionId
          );
        }
      }

      return true;
    }

    getSessionIds(
      projectId = this.activeProjectId
    ) {
      return [
        ...this.ensure(projectId).tabOrder
      ];
    }

    getSessionCount(
      projectId = this.activeProjectId
    ) {
      return this.ensure(
        projectId
      ).tabOrder.length;
    }

    getTotalSessionCount() {
      return this.sessionOwners.size;
    }

    clear() {
      for (
        const workspace
        of this.workspaces.values()
      ) {
        workspace.layout.clear();
      }

      this.workspaces.clear();

      this.sessionOwners.clear();

      this.activeProjectId = null;

      this.ensure(null);
    }
  }

  if (typeof window !== 'undefined') {
    window.DevOrbitTerminalWorkspaces =
      TerminalWorkspaces;
  }

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports =
      TerminalWorkspaces;
  }
})();
