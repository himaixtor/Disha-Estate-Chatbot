const { spawnSync } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const modes = ['development', 'production'];
const requestedMode = process.argv[2];

function build(mode) {
  const adminDirectory = path.resolve(__dirname, '..', 'chatbot-admin');
  const viteCli = path.join(adminDirectory, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [viteCli, 'build', '--mode', mode], {
    cwd: adminDirectory,
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Failed to start the ${mode} build:`, result.error.message);
    process.exitCode = 1;
    return;
  }

  process.exitCode = result.status === null ? 1 : result.status;
}

if (requestedMode) {
  if (!modes.includes(requestedMode)) {
    console.error(`Invalid build environment "${requestedMode}". Choose development or production.`);
    process.exitCode = 1;
  } else {
    build(requestedMode);
  }
} else {
  const prompt = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  function chooseEnvironment() {
    prompt.question('Choose build environment:\n  1) Development\n  2) Production\n> ', (answer) => {
      const mode = answer.trim() === '1' ? 'development' : answer.trim() === '2' ? 'production' : null;

      if (!mode) {
        console.error('Please enter 1 or 2.');
        chooseEnvironment();
        return;
      }

      prompt.close();
      build(mode);
    });
  }

  chooseEnvironment();
}
