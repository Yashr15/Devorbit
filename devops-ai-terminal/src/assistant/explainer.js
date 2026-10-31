class AssistantExplainer {
  explain(context) {
    const out = (context.outputBuffer || '').toLowerCase();
    const cmd = context.command || 'command';

    if (out.includes('command not found') || context.exitCode === 127) {
      const bin = cmd.split(' ')[0];
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: `The shell could not find the executable for "${bin}".`,
        rootCause: 'The CLI binary is either not installed on your Mac or its path (such as /opt/homebrew/bin) is missing from your $PATH.',
        recommendedChecks: [
          `which ${bin}`,
          'echo $PATH',
          `brew search ${bin}`,
        ],
      };
    }

    if (out.includes('cannot connect to the docker daemon')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: 'Docker CLI cannot reach the local Docker daemon socket.',
        rootCause: 'Docker Desktop or Colima is not currently running on your Mac.',
        recommendedChecks: [
          'open -a Docker',
          'docker context ls',
          'ls -la /var/run/docker.sock',
        ],
      };
    }

    if (out.includes('no such file or directory')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: `File or directory referenced in "${cmd}" does not exist.`,
        rootCause: 'The target file path is misspelled, or you are in a different working directory than expected.',
        recommendedChecks: [
          'pwd',
          'ls -la',
        ],
      };
    }

    if (out.includes('connection refused') || out.includes('the connection to the server')) {
      return {
        command: cmd,
        exitCode: context.exitCode,
        outputBuffer: context.outputBuffer,
        summary: 'Network connection to the target endpoint or cluster was refused.',
        rootCause: 'The target service, local port-forward, or Kubernetes cluster (Minikube / Kind / EKS) is stopped or unreachable.',
        recommendedChecks: [
          'kubectl config current-context',
          'kubectl cluster-info',
          'lsof -i -P -n | grep LISTEN',
        ],
      };
    }

    return {
      command: cmd,
      exitCode: context.exitCode,
      outputBuffer: context.outputBuffer,
      summary: `Command "${cmd}" failed with exit code ${context.exitCode}.`,
      rootCause: out ? `Terminal reported: ${context.outputBuffer}` : 'The process returned a non-zero exit code indicating an execution, permission, or syntax error.',
      recommendedChecks: [
        `${cmd.split(' ')[0]} --help`,
        'ls -la',
      ],
    };
  }

  answerQuestion(question, lastError) {
    return {
      command: `Question: ${question}`,
      exitCode: 0,
      summary: lastError
        ? `Regarding your last failed command ("${lastError.command}"): ${lastError.outputBuffer}`
        : 'No failed command recorded yet, or you asked a general DevOps question.',
      rootCause: 'Connect an LLM API key (Ollama, Gemini, or OpenAI) in src/assistant/explainer.js to enable full conversational reasoning.',
      recommendedChecks: [
        'Run a failing command in the left terminal (e.g. cat missing.yaml or docker ps) to test automatic error capture.',
      ],
    };
  }
}

module.exports = { AssistantExplainer };
