const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function chromium() {
  try { return require('playwright-core').chromium; } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    return require(path.join(os.homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules','playwright-core')).chromium;
  }
}
async function abrirNavegador({headless=true}={}) {
  const executables = [
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft','Edge','Application','msedge.exe'),
    path.join(process.env.ProgramFiles || '', 'Google','Chrome','Application','chrome.exe')
  ];
  return chromium().launch({ headless, executablePath:executables.find(p=>fs.existsSync(p)) });
}
module.exports = { abrirNavegador };
