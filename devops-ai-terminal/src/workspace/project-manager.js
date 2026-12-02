
'use strict';

const os = require('node:os');
const { EventEmitter } = require('node:events');

const {
  getOrCreateLocalUser
} = require('../database/database');

const projects = require(
  '../database/repositories/projects'
);

const terminalSessions = require(
  '../database/repositories/terminal-sessions'
);

class ProjectManager extends EventEmitter {
  constructor() {
    super();

    this.user = getOrCreateLocalUser();
    this.activeProjectId = null;
  }

  getUserId() {
    return this.user.id;
  }

  getProfile() {
    return {
      id: this.user.id,
      displayName: this.user.display_name,
      email: this.user.email,
      avatarUrl: this.user.avatar_url,
      authenticated: Boolean(
        this.user.google_subject
      )
    };
  }

  list() {
    return projects.listProjects(
      this.user.id
    );
  }

  getProject(projectId) {
    return projects.getProject(
      this.user.id,
      projectId
    );
  }

  requireProject(projectId) {
    const project = this.getProject(projectId);

    if (!project) {
      throw new Error('Project not found.');
    }

    return project;
  }

  create(options) {
    const project = projects.createProject(
      this.user.id,
      options
    );

    return this.open(project.id);
  }

  open(projectId) {
    const project = projects.openProject(
      this.user.id,
      projectId
    );

    this.activeProjectId = project.id;

    this.notifyChange('opened');

    return project;
  }

  rename(projectId, name) {
    const project = projects.renameProject(
      this.user.id,
      projectId,
      name
    );

    this.notifyChange('renamed');

    return project;
  }

  getActiveProject() {
    if (!this.activeProjectId) {
      return null;
    }

    const project = this.getProject(
      this.activeProjectId
    );

    if (!project) {
      this.activeProjectId = null;
      return null;
    }

    return project;
  }

  closeActiveProject() {
    const previousProjectId =
      this.activeProjectId;

    this.activeProjectId = null;

    if (previousProjectId) {
      this.notifyChange('closed');
    }

    return true;
  }

  getTerminalContext(options = {}) {
    // Explicit null creates a standalone terminal.
    // Undefined uses the currently active project.

    const projectId =
      options.projectId === undefined
        ? this.activeProjectId
        : options.projectId;

    if (projectId === null) {
      return {
        projectId: null,
        cwd: os.homedir()
      };
    }

    const project = this.requireProject(
      projectId
    );

    return {
      projectId: project.id,
      cwd: project.root_path
    };
  }

  getProjectSessions(
    projectId,
    options = {}
  ) {
    this.requireProject(projectId);

    return terminalSessions.listSessions(
      this.user.id,
      {
        projectId,
        status: options.status
      }
    );
  }

  getStandaloneSessions(options = {}) {
    return terminalSessions.listSessions(
      this.user.id,
      {
        projectId: null,
        status: options.status
      }
    );
  }

  getWorkspaceState() {
    return {
      profile: this.getProfile(),
      activeProject: this.getActiveProject(),
      projects: this.list()
    };
  }

  notifyChange(reason) {
    this.emit('project-changed', {
      reason,
      ...this.getWorkspaceState()
    });
  }
}

module.exports = { ProjectManager };
