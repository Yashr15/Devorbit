
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ErrorInterceptor
} = require('../error-interceptor');

const ESC = '\x1b';
const BEL = '\x07';
const ST = '\x1b\\';

function encode(value) {
  return Buffer.from(
    value,
    'utf8'
  ).toString('base64');
}

function start(command) {
  return `${ESC}]633;E;${encode(command)}${BEL}`;
}

function finish(exitCode) {
  return `${ESC}]633;D;${exitCode}${BEL}`;
}

function directory(cwd) {
  return `${ESC}]633;P;Cwd=${encode(cwd)}${BEL}`;
}

function createInterceptor(id = 'terminal-1') {
  const interceptor =
    new ErrorInterceptor(id, '/project');

  const errors = [];

  interceptor.on(
    'error-detected',
    context => errors.push(context)
  );

  return {
    interceptor,
    errors
  };
}

function execute(interceptor, command, output, code) {
  interceptor.feedOutput(
    start(command) +
    output +
    finish(code)
  );
}


// Command attribution

test('failed command retains its own command and output', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'devorbit_alpha',
    'bash: devorbit_alpha: command not found\r\n',
    127
  );

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].command,
    'devorbit_alpha'
  );

  assert.equal(
    errors[0].exitCode,
    127
  );

  assert.equal(
    errors[0].outputBuffer,
    'bash: devorbit_alpha: command not found'
  );
});

test('consecutive failures never reuse previous commands', () => {
  const { interceptor, errors } =
    createInterceptor();

  const commands = [
    'devorbit_alpha',
    'devorbit_beta',
    'devorbit_gamma'
  ];

  for (const command of commands) {
    execute(
      interceptor,
      command,
      `bash: ${command}: command not found\n`,
      127
    );
  }

  assert.equal(errors.length, 3);

  assert.deepEqual(
    errors.map(error => error.command),
    commands
  );

  for (let i = 0; i < commands.length; i++) {
    assert.equal(
      errors[i].outputBuffer,
      `bash: ${commands[i]}: command not found`
    );
  }
});

test('successful commands do not emit errors', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'echo hello',
    'hello\n',
    0
  );

  assert.equal(errors.length, 0);
});

test('successful commands between failures do not leak context', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'devorbit_alpha',
    'alpha failed\n',
    127
  );

  execute(
    interceptor,
    'echo hello',
    'hello\n',
    0
  );

  execute(
    interceptor,
    'devorbit_beta',
    'beta failed\n',
    127
  );

  assert.equal(errors.length, 2);

  assert.equal(
    errors[1].command,
    'devorbit_beta'
  );

  assert.equal(
    errors[1].outputBuffer,
    'beta failed'
  );
});


// Rapid command execution

test('multiple commands in one output chunk remain independent', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    start('alpha') +
    'alpha failed\n' +
    finish(127) +

    start('echo hello') +
    'hello\n' +
    finish(0) +

    start('beta') +
    'beta failed\n' +
    finish(127)
  );

  assert.deepEqual(
    errors.map(error => error.command),
    ['alpha', 'beta']
  );

  assert.deepEqual(
    errors.map(error => error.outputBuffer),
    ['alpha failed', 'beta failed']
  );
});


// Fragmented terminal output

test('fragmented OSC markers are reconstructed correctly', () => {
  const { interceptor, errors } =
    createInterceptor();

  const stream =
    start('devorbit_alpha') +
    'command not found\r\n' +
    finish(127);

  for (const character of stream) {
    interceptor.feedOutput(character);
  }

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].command,
    'devorbit_alpha'
  );

  assert.equal(
    errors[0].outputBuffer,
    'command not found'
  );
});

test('OSC string terminators are supported', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    `${ESC}]633;E;${encode('alpha')}${ST}` +
    'alpha failed\n' +
    `${ESC}]633;D;127${ST}`
  );

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].command,
    'alpha'
  );
});

test('fragmented string terminators are supported', () => {
  const { interceptor, errors } =
    createInterceptor();

  const stream =
    `${ESC}]633;E;${encode('alpha')}${ST}` +
    'alpha failed\n' +
    `${ESC}]633;D;127${ST}`;

  for (const character of stream) {
    interceptor.feedOutput(character);
  }

  assert.equal(errors.length, 1);
  assert.equal(errors[0].command, 'alpha');
});


// Terminal session isolation

test('interleaved terminal failures remain isolated', () => {
  const first =
    createInterceptor('terminal-1');

  const second =
    createInterceptor('terminal-2');

  first.interceptor.feedOutput(
    start('alpha')
  );

  second.interceptor.feedOutput(
    start('beta')
  );

  first.interceptor.feedOutput(
    'alpha failed\n'
  );

  second.interceptor.feedOutput(
    'beta failed\n'
  );

  second.interceptor.feedOutput(
    finish(127)
  );

  first.interceptor.feedOutput(
    finish(127)
  );

  assert.equal(first.errors.length, 1);
  assert.equal(second.errors.length, 1);

  assert.equal(
    first.errors[0].sessionId,
    'terminal-1'
  );

  assert.equal(
    first.errors[0].command,
    'alpha'
  );

  assert.equal(
    first.errors[0].outputBuffer,
    'alpha failed'
  );

  assert.equal(
    second.errors[0].sessionId,
    'terminal-2'
  );

  assert.equal(
    second.errors[0].command,
    'beta'
  );

  assert.equal(
    second.errors[0].outputBuffer,
    'beta failed'
  );
});


// Working directory

test('error context contains the reported working directory', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    directory('/project/backend') +
    start('alpha') +
    'alpha failed\n' +
    finish(127)
  );

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].cwd,
    '/project/backend'
  );
});


// Stale context protection

test('exit marker without command does not emit an error', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    finish(127)
  );

  assert.equal(errors.length, 0);
});

test('duplicate completion markers do not duplicate errors', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'alpha',
    'alpha failed\n',
    127
  );

  interceptor.feedOutput(
    finish(127)
  );

  assert.equal(errors.length, 1);
});

test('malformed command marker clears previous context', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    start('old-command')
  );

  interceptor.feedOutput(
    `${ESC}]633;E;invalid!${BEL}`
  );

  interceptor.feedOutput(
    'unassociated failure\n' +
    finish(127)
  );

  assert.equal(errors.length, 0);
});

test('new command replaces unfinished capture', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    start('old-command') +
    'old output\n'
  );

  execute(
    interceptor,
    'new-command',
    'new failure\n',
    127
  );

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].command,
    'new-command'
  );

  assert.equal(
    errors[0].outputBuffer,
    'new failure'
  );
});

test('reset clears incomplete command state', () => {
  const { interceptor, errors } =
    createInterceptor();

  interceptor.feedOutput(
    start('old-command')
  );

  interceptor.reset();

  interceptor.feedOutput(
    finish(127)
  );

  assert.equal(errors.length, 0);
});


// Output handling

test('ANSI formatting is removed from diagnostic output', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'alpha',
    '\x1b[31mError\x1b[0m\r\n',
    1
  );

  assert.equal(
    errors[0].outputBuffer,
    'Error'
  );
});

test('diagnostic output is limited to recent lines', () => {
  const { interceptor, errors } =
    createInterceptor();

  const output = Array.from(
    { length: 50 },
    (_, index) => `line ${index + 1}`
  ).join('\n');

  execute(
    interceptor,
    'alpha',
    output,
    1
  );

  const lines =
    errors[0].outputBuffer.split('\n');

  assert.equal(lines.length, 30);
  assert.equal(lines[0], 'line 21');
  assert.equal(lines.at(-1), 'line 50');
});

test('silent failures retain an explanatory fallback', () => {
  const { interceptor, errors } =
    createInterceptor();

  execute(
    interceptor,
    'false',
    '',
    1
  );

  assert.equal(errors.length, 1);

  assert.equal(
    errors[0].outputBuffer,
    '(Command exited with non-zero status)'
  );
});
