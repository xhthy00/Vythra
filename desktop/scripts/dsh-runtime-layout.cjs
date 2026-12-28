'use strict';

const path = require('node:path');
const { dsh } = require('../package.json');

const runtimeBaseDir = path.resolve(__dirname, '..', 'vendor', 'dsh-runtime');

function dshRuntimeTargetDir(targetId) {
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(dsh?.version ?? '')) {
    throw new Error('package.json must pin an exact DSH version');
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(targetId)) {
    throw new Error(`Invalid DSH target: ${targetId}`);
  }
  return path.join(runtimeBaseDir, dsh.version, targetId);
}

module.exports = { dshRuntimeTargetDir, runtimeBaseDir };
