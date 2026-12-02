
# DevOrbit — AI Assistant Integration

## 1. Overview

DevOrbit integrates AI-assisted terminal error analysis
and manual AI conversations into an independent,
local-first terminal workspace.

The terminal does not require an AI provider, API key,
internet connection or user account to operate.

AI functionality requires a configured and accessible
provider.

The application uses real AI providers. It does not
generate simulated AI responses or substitute offline
explanations when a provider request fails.

## 2. Architecture

The assistant is separated into the following layers:

| Layer | Responsibility |
| --- | --- |
| Frontend | Provider settings, chat and error cards |
| Preload | Restricted renderer-to-main communication |
| Main process | Request coordination and cancellation |
| Terminal | Session management and error detection |
| Assistant | Context preparation and AI explanations |
| Providers | Communication with external AI services |
| Database | Local provider and workspace persistence |

### Relevant source files

    src/
      assistant/
        config/
          credential-store.js
          provider-manager.js
        providers/
          anthropic.js
          openai-compatible.js
        context.js
        explain.js
        explainer.js
        prompt.js
        redact.js
        schema.js
        test/
          assistant.test.js

      main/
        index.js
        preload.js
        ai-ipc.js
        workspace-ipc.js

      shared/
        ipc-channels.js
        ai-channels.js
        workspace-channels.js

      terminal/
        error-interceptor.js
        shell-integration.js
        pty-manager.js
        session-manager.js

      frontend/
        scripts/
          ai-settings.js
          chat.js
          formatting.js
          terminal.js
          terminal-layout.js
          workspace-layout.js
          renderer.js

## 3. Supported provider configurations

DevOrbit includes configuration support for:

| Provider | Default base URL |
| --- | --- |
| OpenAI | https://api.openai.com/v1 |
| Gemini | https://generativelanguage.googleapis.com/v1beta/openai |
| Anthropic | https://api.anthropic.com |
| Ollama | http://localhost:11434/v1 |
| Custom | User-configured compatible endpoint |

OpenAI, Gemini, Ollama and compatible custom providers
use the OpenAI-compatible adapter.

Anthropic uses its dedicated provider adapter.

Configuration support does not guarantee that every
model or endpoint is available.

Model identifiers must be supported by the selected
provider and accessible to the user's credentials.

## 4. Provider configuration

Providers are configured through the application
Settings interface.

Configuration includes:

- Provider type.
- Configuration name.
- Model identifier.
- API key, when required.
- Base URL for configurable endpoints.

The user can create, edit, select, test and remove
provider configurations.

Provider configuration and successful connectivity
are separate states.

A saved configuration does not prove that the API key,
model or endpoint is valid.

Connection testing performs an actual provider request.

## 5. Credential storage

Provider configuration is stored locally using SQLite.

API credentials are managed by credential-store.js
using Electron's asynchronous safeStorage APIs.

The implementation is intended to:

- Encrypt API keys before database storage.
- Decrypt credentials only when required.
- Keep decrypted credentials out of renderer responses.
- Preserve existing credentials when editing unrelated
  configuration fields.
- Reject unsupported or unavailable encryption.

API keys must never be included in source control,
application logs or terminal error messages.

Asynchronous encryption, decryption and compatibility
with previously stored credentials require runtime
verification on macOS and Windows.

## 6. Restricted IPC bridges

The preload exposes four dedicated application APIs:

- window.devorbitTerminal
- window.devorbitWorkspace
- window.devorbitAI
- window.devorbitAssistant

The renderer does not receive unrestricted access
to ipcRenderer or Node.js APIs.

The main process validates the IPC sender and
application window.

Terminal input and resize operations require explicit
terminal session identifiers.

### AI configuration API

    devorbitAI.listProviders()
    devorbitAI.createProvider(config)
    devorbitAI.updateProvider(id, config)
    devorbitAI.removeProvider(id)
    devorbitAI.selectProvider(id)
    devorbitAI.testConnection(id)
    devorbitAI.getStatus()
    devorbitAI.setAutomaticAnalysis(enabled)
    devorbitAI.onStatusChanged(callback)

### Assistant API

    devorbitAssistant.ask(question, options)
    devorbitAssistant.cancel(requestId)
    devorbitAssistant.onRequestStarted(callback)
    devorbitAssistant.onRequestFailed(callback)
    devorbitAssistant.onRequestCancelled(callback)
    devorbitAssistant.onExplanation(callback)
    devorbitAssistant.onReply(callback)

Event subscription methods return unsubscribe
functions.

## 7. Automatic terminal error analysis

Automatic analysis is controlled independently
through the assistant toggle.

The intended processing sequence is:

    Terminal command
        |
    Shell integration
        |
    Error interceptor
        |
    Terminal session manager
        |
    Main process
        |
    Assistant context preparation
        |
    Selected AI provider
        |
    Explanation validation
        |
    Frontend error card

When a supported shell reports a failed command,
the interceptor creates a session-specific error
context.

The main process checks whether:

- An AI provider is configured.
- Automatic analysis is enabled.
- The terminal session is running.
- The concurrent request limit permits another request.

An eligible request produces a pending error card
before the provider response is received.

The same request card is subsequently updated with
the explanation, failure or cancellation.

Disabling automatic analysis prevents new automatic
AI requests and cancels affected in-flight requests.

Shell integration remains a platform-dependent
component requiring runtime verification.

Bash command lifecycle integration is currently
incomplete.

## 8. Manual AI conversations

Manual conversations operate independently of
automatic terminal error analysis.

A manual question can be submitted using:

    window.devorbitAssistant.ask(
      'Explain this command',
      {
        sessionId: selectedSessionId,
        includeContext: false
      }
    );

The preload generates a request identifier unless
one is explicitly supplied.

Terminal context is attached only when
includeContext is explicitly true.

When context attachment is enabled, the assistant
can receive the selected session's latest captured
error context.

Manual chat does not require automatic analysis
to be enabled.

Persistent conversation history and multi-turn
conversation context are not yet established as
complete application features.

## 9. Context preparation and privacy

Terminal error context may contain:

- Failed command.
- Working directory.
- Exit status.
- Captured terminal output.
- Command duration.

Before transmission to an AI provider, the assistant
prepares a bounded and redacted context.

Context preparation includes:

- Removing terminal control sequences.
- Redacting recognized credentials and secrets.
- Anonymizing recognized home-directory paths.
- Limiting command and output lengths.
- Recording context truncation information.

Raw terminal keystrokes are not used to reconstruct
commands.

Redaction reduces exposure but cannot guarantee
detection of every sensitive value.

Users should avoid submitting confidential information
to external AI providers.

## 10. Structured error explanations

Automatic error explanations are requested in a
structured format containing:

- Summary.
- Likely cause.
- Supporting evidence.
- Suggested checks.
- Confidence.

The assistant validates the model response before
returning it to the renderer.

Evidence must match lines from the prepared terminal
context.

Unsupported evidence is discarded.

Confidence may be reduced when evidence is missing,
unsupported or affected by context truncation.

An AI explanation remains a suggestion, not proof
of the underlying root cause.

DevOrbit does not automatically execute commands
suggested by an AI provider.

## 11. AI request lifecycle

Each AI request has an independent request identifier.

Request states include:

| State | Meaning |
| --- | --- |
| Pending | Request has started |
| Completed | Provider response received and processed |
| Failed | Request could not be completed |
| Cancelled | Request was intentionally interrupted |

Requests retain metadata identifying the associated
terminal session, provider, model and configuration
revision.

The main process limits concurrent AI requests.

Requests may be cancelled when:

- The user explicitly cancels a request.
- Relevant provider configuration changes.
- Automatic analysis is disabled.
- The associated automatic-analysis terminal closes.
- The renderer disconnects.
- The application shuts down.

Late responses must not replace responses belonging
to a different request or provider configuration.

## 12. Provider error handling

Provider failures are represented as structured
application errors.

Examples include:

| Error | Meaning |
| --- | --- |
| AUTHENTICATION_FAILED | Authentication rejected |
| ACCESS_DENIED | Provider access denied |
| MODEL_OR_ENDPOINT_NOT_FOUND | Model or endpoint unavailable |
| RATE_LIMIT_OR_QUOTA | Request or quota limit reached |
| PROVIDER_UNAVAILABLE | Provider temporarily unavailable |
| REQUEST_TIMEOUT | Request exceeded its time limit |
| INVALID_EXPLANATION | Invalid structured explanation |
| REQUEST_CANCELLED | Request interrupted |

Provider failures must be displayed in the
corresponding request card.

A failed provider request must not be presented
as a successful AI explanation.

Provider errors must not interrupt ordinary
terminal input or output.

## 13. Renderer safety

AI responses and terminal output are untrusted data.

Renderer controllers should:

- Use textContent for untrusted text.
- Create formatting elements through DOM APIs.
- Avoid injecting model-generated HTML.
- Keep request cards associated with request IDs.
- Preserve terminal session identity.
- Dispose event subscriptions when appropriate.

Suggested commands are displayed for user review.

They must not be executed automatically.

## 14. Local workspace independence

The terminal and workspace layers remain independent
of AI provider availability.

Users should be able to operate terminal sessions
without configuring an AI provider.

SQLite stores local workspace and terminal session
metadata.

Project-related backend operations are implemented,
but complete project management UI, persistent
conversation history and optional Google sign-in
remain separate development work.

## 15. Automated testing

Run the assistant test suite from the repository root:

    node --test src/assistant/test/assistant.test.js

Run database and workspace tests using Electron's
Node runtime on macOS:

    ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron \
      --test \
      src/database/test/database.test.js \
      src/database/test/workspace.test.js

The Electron runtime is used for native database
module compatibility.

Automated tests cover selected assistant, database
and workspace behaviours.

Local HTTP fixtures used in automated tests are
not application AI providers.

Passing automated tests does not establish successful
live provider connectivity or complete Electron
runtime functionality.

## 16. Runtime verification checklist

### macOS

- [ ] Application starts without fatal errors.
- [ ] Terminal works without an AI configuration.
- [ ] Terminal input and output remain responsive.
- [ ] Independent terminal sessions work correctly.
- [ ] Nested terminal splits resize correctly.
- [ ] Terminal session identity is preserved.
- [ ] Zsh command lifecycle detection works.
- [ ] Bash command lifecycle integration is completed.
- [ ] Failed commands produce appropriate error context.
- [ ] Provider credentials encrypt and decrypt correctly.
- [ ] Existing saved credentials remain accessible.
- [ ] Real provider connection testing succeeds.
- [ ] Manual AI conversations work.
- [ ] Automatic analysis works with supported shells.
- [ ] Provider failures appear in the correct card.
- [ ] Automatic analysis can be disabled.
- [ ] Manual context attachment requires explicit consent.
- [ ] Request cancellation works.
- [ ] Application shutdown releases native resources.

### Windows

- [ ] Native dependencies install successfully.
- [ ] Electron starts without native module errors.
- [ ] PowerShell terminal sessions operate correctly.
- [ ] PowerShell command lifecycle detection works.
- [ ] Failed command output and status are captured.
- [ ] Terminal input, resizing and nested splits work.
- [ ] Project paths and working directories are valid.
- [ ] Credential encryption and decryption work.
- [ ] Real provider requests succeed.
- [ ] Provider errors and cancellation are handled.
- [ ] Application shutdown releases native resources.

## 17. Implementation status

| Component | Status |
| --- | --- |
| Dedicated IPC bridges | Implemented |
| Provider configuration | Implemented; runtime verification pending |
| Asynchronous credential storage | Implemented; runtime verification pending |
| Real provider adapters | Implemented; live verification pending |
| Independent terminal sessions | Implemented; runtime verification pending |
| Recursive terminal splits | Implemented; runtime verification pending |
| Automatic error analysis | Implemented; shell integration incomplete |
| Manual AI chat | Implemented; runtime verification pending |
| Request cancellation | Implemented; runtime verification pending |
| Context redaction | Implemented; limitations remain |
| Project management backend | Implemented; runtime verification pending |
| Complete project management UI | Pending |
| Persistent conversation history | Pending |
| Optional Google authentication | Pending |
| Cross-platform stabilization | Pending |

## 18. Known limitations

The following issues require further investigation
or implementation before a stable release:

- Bash command lifecycle integration.
- PowerShell exit status and output capture accuracy.
- Asynchronous safeStorage return-value compatibility.
- Previously encrypted credential compatibility.
- Live provider authentication and model availability.
- Shutdown during active provider connection testing.
- Terminal rendering and resize behaviour.
- Renderer reload and terminal output recovery.
- Long-running conversation memory usage.

## 19. Development scope

The current development priority is application
stabilization, removal of obsolete code and
cross-platform verification.

Docker integration is outside the current scope.

Development must not introduce simulated AI providers
or fabricated AI explanations.

New features should not be treated as complete
until their implementation and runtime behaviour
have been verified.
