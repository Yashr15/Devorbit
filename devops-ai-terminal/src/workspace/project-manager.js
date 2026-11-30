const {
  getOrCreateLocalUser
} = require('../database/database');

const projects = require('../database/repositories/projects');

class ProjectManager {
  constructor() {
    this.user = getOrCreateLocalUser();
    this.activeProjectId = null;
  }

  getProfile() {
    return {
      id: this.user.id,
      displayName: this.user.display_name,
      email: this.user.email,
      avatarUrl: this.user.avatar_url,
      authenticated: Boolean(this.user.google_subject)
    };
  }

  list() {
    return projects.listProjects(this.user.id);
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

    return project;
  }

  rename(projectId, name) {
    return projects.renameProject(
      this.user.id,
      projectId,
      name
    );
  }

  getActiveProject() {
    if (!this.activeProjectId) {
      return null;
    }

    return projects.getProject(
      this.user.id,
      this.activeProjectId
    );
  }

  closeActiveProject() {
    this.activeProjectId = null;
    return true;
  }
}

module.exports = { ProjectManager };