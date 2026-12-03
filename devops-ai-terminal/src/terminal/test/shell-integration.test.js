
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  spawnSync
} = require('node:child_process');

const {
  createShellConfiguration
} = require('../shell-integration');

const {
  ErrorInterceptor
} = require('../error-interceptor');


function findSupportedBash() {
  const candidates = [
    process.env.DEVORBIT_TEST_BASH,
    '/opt/homebrew/bin/bash',
    '/usr/local/bin/bash',
    'bash'
  ].filter(Boolean);

  for (const shell of candidates) {
    const result = spawnSync(
      shell,

      [
        '--noprofile',
        '--norc',
        '-c',
        'printf "%s.%s" "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"'
      ],

      {
        encoding: 'utf8',
        timeout: 5000
      }
    );

    if (
      result.error ||
      result.status !== 0
    ) {
      continue;
    }

    const [major, minor] =
      result.stdout.trim().split('.').map(Number);

    if (
      major > 4 ||
      (major === 4 && minor >= 4)
    ) {
      return shell;
    }
  }

  return null;
}


const bash =
  process.platform === 'win32'
    ? null
    : findSupportedBash();


function runBash(commands) {
  const configuration =
    createShellConfiguration({
      shell: bash
    });

  const home = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      'devorbit-shell-test-'
    )
  );

  try {
    assert.equal(
      configuration.integration,
      'bash'
    );

    const rcFile =
      configuration.args[1];

    const startup =
      fs.readFileSync(rcFile, 'utf8');

    const integrationStart =
      startup.indexOf(
        '__devorbit_encode() {'
      );

    assert.ok(
      integrationStart >= 0,
      'Bash integration was not generated'
    );

    // Execute the real generated integration,
    // without sourcing personal shell profiles.

    const isolatedStartup = [
      'set -o history',
      'HISTCONTROL=',
      'HISTIGNORE=',
      'HISTFILE=/dev/null',
      'PS1=',
      'PS2=',
      'PS0=',
      'PROMPT_COMMAND=',
      'history -c',

      startup.slice(integrationStart)
    ].join('\n');

    fs.writeFileSync(
      rcFile,
      isolatedStartup,
      'utf8'
    );

    const env = {
      ...configuration.env,

      HOME: home,
      HISTFILE: '/dev/null',
      TERM: 'dumb'
    };

    delete env.BASH_ENV;
    delete env.ENV;

    const result = spawnSync(
      '/bin/sh',

      [
        '-c',
        'exec "$@" 2>&1',
        'devorbit-test',
        bash,
        '--noprofile',
        '--rcfile',
        rcFile,
        '-i'
      ],

      {
        input: [
          ...commands,
          'exit 0',
          ''
        ].join('\n'),

        encoding: 'utf8',

        env,

        cwd: home,

        timeout: 10000,

        maxBuffer: 1024 * 1024
      }
    );

    assert.ifError(result.error);

    assert.equal(
      result.status,
      0,
      result.stderr
    );

    const interceptor =
      new ErrorInterceptor(
        'bash-test',
        home
      );

    const errors = [];

    interceptor.on(
      'error-detected',
      context => errors.push(context)
    );

    // Bash prompt markers and command output must
    // arrive through the same ordered stream.

    assert.ok(
      result.stdout.includes('\x1b]633;E;'),
      'No command-start markers captured'
    );

    assert.ok(
      /\x1b\](?:133|633);D;/.test(result.stdout),
      'No command-completion markers captured'
    );

    interceptor.feedOutput(result.stdout);

    return {
      errors,
      stdout: result.stdout,
      stderr: result.stderr
    };

  } finally {
    configuration.cleanup();

    fs.rmSync(home, {
      recursive: true,
      force: true
    });
  }
}


const options = {
  skip: bash
    ? false
    : 'Bash 4.4+ integration environment unavailable'
};


test(
  'Bash attributes consecutive failures to current commands',
  options,
  () => {
    const result = runBash([
      'devorbit_missing_alpha',
      'devorbit_missing_beta',
      'devorbit_missing_gamma'
    ]);

    assert.deepEqual(
      result.errors.map(
        error => error.command
      ),

      [
        'devorbit_missing_alpha',
        'devorbit_missing_beta',
        'devorbit_missing_gamma'
      ]
    );

    assert.deepEqual(
      result.errors.map(
        error => error.exitCode
      ),

      [127, 127, 127]
    );
  }
);


test(
  'Bash successful commands do not trigger automatic errors',
  options,
  () => {
    const result = runBash([
      'echo hello',
      'true',
      'printf "success\\n"'
    ]);

    assert.equal(
      result.errors.length,
      0
    );
  }
);


test(
  'Bash preserves attribution across successful commands',
  options,
  () => {
    const result = runBash([
      'devorbit_missing_alpha',
      'echo hello',
      'devorbit_missing_beta',
      'true',
      'devorbit_missing_gamma'
    ]);

    assert.deepEqual(
      result.errors.map(
        error => error.command
      ),

      [
        'devorbit_missing_alpha',
        'devorbit_missing_beta',
        'devorbit_missing_gamma'
      ]
    );
  }
);


test(
  'Bash preserves nonzero command exit status',
  options,
  () => {
    const result = runBash([
      'false'
    ]);

    assert.equal(
      result.errors.length,
      1
    );

    assert.equal(
      result.errors[0].command,
      'false'
    );

    assert.equal(
      result.errors[0].exitCode,
      1
    );
  }
);


test(
  'Bash preserves command arguments',
  options,
  () => {
    const result = runBash([
      'devorbit_missing_command --flag "hello world"'
    ]);

    assert.equal(
      result.errors.length,
      1
    );

    assert.equal(
      result.errors[0].command,
      'devorbit_missing_command --flag "hello world"'
    );
  }
);


test(
  'Bash captures repeated identical failed commands',
  options,
  () => {
    const result = runBash([
      'devorbit_missing_alpha',
      'devorbit_missing_alpha'
    ]);

    assert.deepEqual(
      result.errors.map(
        error => error.command
      ),

      [
        'devorbit_missing_alpha',
        'devorbit_missing_alpha'
      ]
    );
  }
);
