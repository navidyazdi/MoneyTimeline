// SFTP for the cloud backup through the system's own sftp program (no packages): a batch file of commands,
// a private key file (0600) in the data folder, and sshpass for a password.
// Host keys: the first connection is trusted and remembered in DATA_DIR/known_hosts; a changed key is refused.
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, rmSync, existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const TIMEOUT = +process.env.SFTP_TIMEOUT_MS || 60000;
const say = msg => new Error(msg);

// values end up in a command line and a batch file: refuse anything that could be read as an option or a command
function check(cfg) {
  const host = String(cfg.host || '').trim().replace(/^\[(.*)\]$/, '$1'), user = String(cfg.username || '').trim();
  if (!host) throw say('Enter the server address.');
  if (!/^[A-Za-z0-9._:-]+$/.test(host) || host.startsWith('-')) throw say('The server address can only have letters, digits, dots, dashes and colons.');
  if (!user) throw say('Enter the user name.');
  if (!/^[A-Za-z0-9._@\\-]+$/.test(user) || user.startsWith('-')) throw say('The user name has characters SFTP can’t use.');
  const port = String(cfg.port || '').trim() || '22';
  if (!/^\d{1,5}$/.test(port)) throw say('The port has to be a number, for example 22.');
  const path = String(cfg.path || '').trim();
  if (/["\\\x00-\x1f]/.test(path)) throw say('The folder can’t contain quotes, backslashes or line breaks.');
  if (!cfg.password && !cfg.privateKey) throw say('Enter a password or a private key.');
  return { host, user, port, path };
}
const quote = s => '"' + s + '"';

// the folder commands: make every part (a leading "-" tells sftp to carry on when it exists), then go there
function folderLines(path) {
  if (!path) return [];
  const parts = path.split('/').filter(Boolean), abs = path.startsWith('/'), out = [];
  parts.forEach((p, i) => out.push('-mkdir ' + quote((abs ? '/' : '') + parts.slice(0, i + 1).join('/'))));
  out.push('cd ' + quote(path));
  return out;
}

function explain(code, err, cfg) {
  const all = err.trim(), low = all.toLowerCase(), host = cfg.host;
  if (code === 5 || /permission denied|authentication failed|too many authentication failures/.test(low)) return 'The user name, password or key was refused.';
  if (/could not resolve hostname|name or service not known|nodename nor servname/.test(low)) return `Couldn’t find the server ${host}. Check the address.`;
  if (/connection refused/.test(low)) return `${host} refused the connection on port ${cfg.port || 22}. Check the port and that SSH is running.`;
  if (/timed out|timeout/.test(low)) return `${host} didn’t answer in time.`;
  if (/host identification has changed|host key verification failed/.test(low) || code === 6) return `The server’s host key is not the one seen at the first connection. If you changed the server, remove its line from known_hosts in the data folder.`;
  if (/invalid format|error in libcrypto|load key/.test(low)) return 'The private key couldn’t be read. Paste the whole key, including the BEGIN and END lines (keys with a passphrase are not supported).';
  if (/no such file|not found/.test(low)) return 'The folder or file doesn’t exist on the server.';
  if (/failed to run command/.test(low)) return 'The sftp program isn’t installed on this computer (the Docker image has it).';
  const last = all.split(/\r?\n/).filter(l => l && !/^sftp>/.test(l)).pop();
  return last ? 'SFTP failed: ' + last : `SFTP failed (exit code ${code}).`;
}

export function makeSftp(dataDir) {
  const dir = join(dataDir, 'ssh'), known = join(dataDir, 'known_hosts');
  // run one batch of sftp commands; resolves with stderr, rejects with a plain message
  function run(cfg, lines, work) {
    const v = check(cfg);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const args = ['-o', 'BatchMode=' + (cfg.password && !cfg.privateKey ? 'no' : 'yes'), '-b', join(work, 'batch'), '-P', v.port,
      '-o', 'StrictHostKeyChecking=accept-new', '-o', 'UserKnownHostsFile=' + known, '-o', 'ConnectTimeout=15',
      '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=2', '-o', 'LogLevel=ERROR', '-o', 'NumberOfPasswordPrompts=1'];
    if (cfg.privateKey) {
      // one file per key, named after its hash, readable only by this user (ssh refuses it otherwise)
      const key = String(cfg.privateKey).replace(/\r\n/g, '\n').trim() + '\n';
      const file = join(dir, 'key-' + createHash('sha256').update(key).digest('hex').slice(0, 16));
      if (!existsSync(file)) writeFileSync(file, key, { mode: 0o600 });
      args.push('-i', file, '-o', 'IdentitiesOnly=yes', '-o', 'PasswordAuthentication=no');
    } else args.push('-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=password,keyboard-interactive');
    args.push('--', v.user + '@' + v.host);
    writeFileSync(join(work, 'batch'), lines.join('\n') + '\n', { mode: 0o600 });
    // the password goes to sshpass in its environment, never on the command line
    const usePass = cfg.password && !cfg.privateKey;
    const cmd = usePass ? 'sshpass' : 'sftp', argv = usePass ? ['-e', 'sftp'].concat(args) : args;
    return new Promise((resolve, reject) => {
      let err = '', done = false;
      const p = spawn(cmd, argv, { env: Object.assign({}, process.env, usePass ? { SSHPASS: String(cfg.password) } : {}), stdio: ['ignore', 'pipe', 'pipe'] });
      const t = setTimeout(() => { if (!done) { done = true; p.kill('SIGKILL'); reject(say(`${v.host} didn’t answer in time.`)); } }, TIMEOUT);
      p.stdout.on('data', () => {});
      p.stderr.on('data', d => { err += d; });
      p.on('error', e => {
        if (done) return; done = true; clearTimeout(t);
        reject(say(e.code === 'ENOENT' ? `The ${cmd} program isn’t installed on this computer, so SFTP${usePass ? ' with a password' : ''} can’t work here. (The Docker image has it; elsewhere install ${usePass ? 'sshpass and ' : ''}openssh-client.)` : 'SFTP couldn’t start: ' + e.message));
      });
      p.on('close', code => { if (done) return; done = true; clearTimeout(t); code === 0 ? resolve(err) : reject(Object.assign(say(explain(code, err, v)), { stderr: err })); });
    });
  }
  // a private scratch folder per call, removed afterwards
  async function withWork(fn) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const work = mkdtempSync(join(dir, 'run-'));
    try { return await fn(work); } finally { rmSync(work, { recursive: true, force: true }); }
  }
  const sftp = {
    label: 'SFTP (SSH)',
    fields: [
      { key: 'host', label: 'Server', type: 'text', secret: false, placeholder: 'nas.local', hint: '' },
      { key: 'port', label: 'Port', type: 'text', secret: false, placeholder: '22', hint: '' },
      { key: 'username', label: 'User name', type: 'text', secret: false, placeholder: '', hint: '' },
      { key: 'password', label: 'Password', type: 'password', secret: true, placeholder: '', hint: 'Or leave it empty and paste a private key below.' },
      { key: 'privateKey', label: 'Private key', type: 'textarea', secret: true, placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----', hint: 'A key without a passphrase. Its public half goes into ~/.ssh/authorized_keys on the server.' },
      { key: 'path', label: 'Folder', type: 'text', secret: false, placeholder: 'money-timeline', hint: 'Relative to your home folder, or starting with /. Made at the first backup.' },
    ],
    putAll: (cfg, files) => withWork(async work => {
      const v = check(cfg), lines = folderLines(v.path);
      files.forEach((f, i) => {
        if (!/^[\w.-]+$/.test(f.name)) throw say('Bad file name ' + f.name);
        writeFileSync(join(work, 'f' + i), f.text, { mode: 0o600 });
        lines.push('put ' + quote(join(work, 'f' + i)) + ' ' + quote(f.name));
      });
      await run(cfg, lines, work);
    }),
    put(cfg, name, text) { return this.putAll(cfg, [{ name, text }]); },
    get: (cfg, name) => withWork(async work => {
      const v = check(cfg), out = join(work, 'out');
      if (!/^[\w.-]+$/.test(name)) throw say('Bad file name ' + name);
      const lines = v.path ? ['cd ' + quote(v.path)] : [];
      lines.push('get ' + quote(name) + ' ' + quote(out));
      try { await run(cfg, lines, work); }
      catch (e) { if (/no such file|not found/i.test(e.stderr || '')) return null; throw e; }
      return existsSync(out) ? readFileSync(out, 'utf8') : null;
    }),
    test: cfg => withWork(async work => { const v = check(cfg); await run(cfg, folderLines(v.path).concat(['pwd']), work); }),
  };
  return sftp;
}
