
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function shellName(shell) {
  return path.basename(shell)
    .replace(/\.exe$/i, '')
    .toLowerCase();
}

function resolveShell(preferredShell) {
  if (
    typeof preferredShell === 'string' &&
    preferredShell.trim()
  ) {
    return preferredShell.trim();
  }

  if (process.platform === 'win32') {
    const systemRoot =
      process.env.SystemRoot || 'C:\\Windows';

    const powershell = path.join(
      systemRoot,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    );

    if (fs.existsSync(powershell)) {
      return powershell;
    }

    return process.env.ComSpec || 'cmd.exe';
  }

  return process.env.SHELL ||
    os.userInfo().shell ||
    '/bin/zsh';
}

function createEnvironment() {
  const env = {
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    DEVORBIT_TERMINAL: '1'
  };

  for (const key of Object.keys(env)) {
    if (typeof env[key] !== 'string') {
      delete env[key];
    }
  }

  return env;
}

const ZSH_INTEGRATION = String.raw`
autoload -Uz add-zsh-hook

__devorbit_encode() {
  printf '%s' "$1" | command base64 | command tr -d '\r\n'
}

__devorbit_preexec() {
  local encoded
  encoded="$(__devorbit_encode "$1")"

  printf '\033]633;P;Cwd=%s\007' \
    "$(__devorbit_encode "$PWD")"

  printf '\033]633;E;%s\007' "$encoded"
}

__devorbit_precmd() {
  local exit_status=$?

  printf '\033]633;D;%s\007' "$exit_status"

  printf '\033]633;P;Cwd=%s\007' \
    "$(__devorbit_encode "$PWD")"

  return "$exit_status"
}

add-zsh-hook preexec __devorbit_preexec
add-zsh-hook precmd __devorbit_precmd
`;



const BASH_INTEGRATION = String.raw`
__devorbit_encode() {
  printf '%s' "$1" | command base64 | command tr -d '\r\n'
}

__devorbit_preexec() {
  local history_entry
  local command_text

  history_entry="$(HISTTIMEFORMAT= builtin history 1)" || return 0

  if [[ "$history_entry" =~ ^[[:blank:]]*[0-9]+[[:blank:]]+(.+)$ ]]; then
    command_text="\${BASH_REMATCH[1]}"
  else
    return 0
  fi

  [[ -n "$command_text" ]] || return 0

  printf '\033]633;P;Cwd=%s\007' \
    "$(__devorbit_encode "$PWD")"

  printf '\033]633;E;%s\007' \
    "$(__devorbit_encode "$command_text")"
}

__devorbit_precmd() {
  local exit_status=$?

  printf '\033]633;D;%s\007' "$exit_status"

  printf '\033]633;P;Cwd=%s\007' \
    "$(__devorbit_encode "$PWD")"

  return "$exit_status"
}

if (( BASH_VERSINFO[0] > 4 ||
      (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )); then

  PS0='$(__devorbit_preexec)'"$PS0"

  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a "* ]]; then
    PROMPT_COMMAND=(__devorbit_precmd "\${PROMPT_COMMAND[@]}")
  else
    PROMPT_COMMAND="__devorbit_precmd\${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
  fi
fi
`.replace(/\\\$/g, '$');




const POWERSHELL_INTEGRATION = String.raw`
$global:DevOrbitLastHistoryId = -1

function global:ConvertTo-DevOrbitBase64 {
    param([string]$Value)

    return [Convert]::ToBase64String(
        [Text.Encoding]::UTF8.GetBytes($Value)
    )
}

$global:DevOrbitOriginalPrompt = $function:prompt

function global:prompt {
    $success = $?
    $nativeExit = $LASTEXITCODE

    $history = Get-History -Count 1

    if (
        $null -ne $history -and
        $history.Id -ne $global:DevOrbitLastHistoryId
    ) {
        $global:DevOrbitLastHistoryId = $history.Id

        $command = ConvertTo-DevOrbitBase64 $history.CommandLine
        $directory = ConvertTo-DevOrbitBase64 (Get-Location).Path

        $exitCode = 0

        if (-not $success) {
            $exitCode = 1
        }

        $esc = [char]27
        $bel = [char]7

        [Console]::Write(
            "$esc]633;P;Cwd=$directory$bel"
        )

        [Console]::Write(
            "$esc]633;E;$command$bel"
        )

        [Console]::Write(
            "$esc]633;D;$exitCode$bel"
        )
    }

    $global:LASTEXITCODE = $nativeExit

    if ($global:DevOrbitOriginalPrompt) {
        & $global:DevOrbitOriginalPrompt
    } else {
        "PS $($executionContext.SessionState.Path.CurrentLocation)> "
    }
}
`;

function createZshConfiguration(env) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'devorbit-zsh-')
  );

  try {
    const originalZdotdir =
      env.ZDOTDIR || os.homedir();

    env.DEVORBIT_ORIGINAL_ZDOTDIR =
      originalZdotdir;

    env.ZDOTDIR = directory;

    const startup = [
      'if [[ -r "$DEVORBIT_ORIGINAL_ZDOTDIR/.zshrc" ]]; then',
      '  source "$DEVORBIT_ORIGINAL_ZDOTDIR/.zshrc"',
      'fi',
      ZSH_INTEGRATION
    ].join('\n');

    fs.writeFileSync(
      path.join(directory, '.zshrc'),
      startup,
      {
        encoding: 'utf8',
        mode: 0o600
      }
    );

    return {
      args: ['-i'],
      integration: 'zsh',
      cleanup() {
        fs.rmSync(directory, {
          recursive: true,
          force: true
        });
      }
    };
  } catch (error) {
    fs.rmSync(directory, {
      recursive: true,
      force: true
    });

    throw error;
  }
}



function createBashConfiguration(env) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'devorbit-bash-')
  );

  try {
    const rcFile = path.join(
      directory,
      'bashrc'
    );

    const startup = [
      'if [[ -r /etc/profile ]]; then',
      '  source /etc/profile',
      'fi',

      'if [[ -r "$HOME/.bash_profile" ]]; then',
      '  source "$HOME/.bash_profile"',
      'elif [[ -r "$HOME/.bash_login" ]]; then',
      '  source "$HOME/.bash_login"',
      'elif [[ -r "$HOME/.profile" ]]; then',
      '  source "$HOME/.profile"',
      'elif [[ -r "$HOME/.bashrc" ]]; then',
      '  source "$HOME/.bashrc"',
      'fi',

      BASH_INTEGRATION
    ].join('\n');

    fs.writeFileSync(
      rcFile,
      startup,
      {
        encoding: 'utf8',
        mode: 0o600
      }
    );

    return {
      args: [
        '--rcfile',
        rcFile,
        '-i'
      ],

      integration: 'bash',

      cleanup() {
        fs.rmSync(directory, {
          recursive: true,
          force: true
        });
      }
    };

  } catch (error) {
    fs.rmSync(directory, {
      recursive: true,
      force: true
    });

    throw error;
  }
}



function createPowerShellConfiguration() {
  const encoded = Buffer.from(
    POWERSHELL_INTEGRATION,
    'utf16le'
  ).toString('base64');

  return {
    args: [
      '-NoLogo',
      '-NoExit',
      '-EncodedCommand',
      encoded
    ],
    integration: 'powershell',
    cleanup() {}
  };
}

function createShellConfiguration(options = {}) {
  const shell = resolveShell(options.shell);
  const name = shellName(shell);
  const env = createEnvironment();

  let configuration;

  switch (name) {
    case 'zsh':
      configuration = createZshConfiguration(env);
      break;

    case 'powershell':
    case 'pwsh':
      configuration = createPowerShellConfiguration();
      break;

    case 'bash':
        configuration = createBashConfiguration(env);
        break;

    case 'cmd':
      configuration = {
        args: [],
        integration: null,
        cleanup() {}
      };
      break;

    default:
      configuration = {
        args: ['-i'],
        integration: null,
        cleanup() {}
      };
  }

  return {
    shell,
    name,
    env,
    ...configuration
  };
}

module.exports = {
  resolveShell,
  createShellConfiguration
};
