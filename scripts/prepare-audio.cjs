// Both native builds use the adapter shipped with the pinned player package.
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const platform = process.argv[2];
if (!['ios', 'android'].includes(platform)) throw Error('Expected ios or android');
const root = path.resolve(__dirname, '..');
const adapter = path.join(root, 'node_modules/@dablulite/rn-audio-stream/native');
const hash = createHash('sha256');
for (const name of fs.readdirSync(adapter, {recursive: true}).sort()) {
  const file = path.join(adapter, name);
  if (fs.statSync(file).isFile()) hash.update(name).update(fs.readFileSync(file));
}
const cache = path.join(root, 'node_modules/.cache/sonder-audio');
const output = path.join(cache, platform + '-' + hash.digest('hex').slice(0, 16));
if (!fs.existsSync(output)) {
  fs.mkdirSync(cache, {recursive: true});
  const tmp = fs.mkdtempSync(path.join(cache, 'prepare-'));
  try {
    const target = path.join(tmp, 'adapter');
    execFileSync(process.execPath, [path.join(adapter, 'prepare.cjs'), platform, target],
      {stdio: 'pipe'});
    try {
      fs.renameSync(target, output);
    } catch (error) {
      if (!fs.existsSync(output)) throw error;
    }
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}
process.stdout.write(output);
