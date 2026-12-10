// A small FTP / FTPS client for the cloud backup, with node:net and node:tls only (no packages).
//   secure: 'none' (plain FTP), 'explicit' (AUTH TLS on port 21, FileZilla's "explicit FTP over TLS") or 'implicit' (TLS from the start, port 990)
//   Passive mode only (EPSV, then PASV), binary transfers. The data connection always goes to the address of the
//   control connection: servers behind a router often announce an inside address, and it stops FTP bounce tricks.
import net from 'node:net';
import tls from 'node:tls';

const TIMEOUT = +process.env.FTP_TIMEOUT_MS || 20000;

// plain-English errors for the things that usually go wrong
function friendly(e, cfg) {
  if (e && e.friendly) return e;
  const host = cfg.host, port = portOf(cfg), code = (e && e.code) || '';
  let msg;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') msg = `Couldn’t find the server ${host}. Check the address.`;
  else if (code === 'ECONNREFUSED') msg = `${host} refused the connection on port ${port}. Check the port and that the FTP server is running.`;
  else if (code === 'ETIMEDOUT' || code === 'TIMEOUT') msg = `${host} didn’t answer in time.`;
  else if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'CLOSED') msg = 'The FTP server closed the connection.';
  else if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(code)) msg = `The server’s certificate isn’t trusted (${e.message}). If it is self-signed, choose “Accept any certificate”.`;
  else if (/wrong version number|unknown protocol|packet length/i.test(String(e && e.message))) msg = 'The secure connection failed: check the encryption setting (explicit or implicit TLS) and the port.';
  else msg = (e && e.message) || String(e);
  return Object.assign(new Error(msg), { friendly: true });
}
const say = msg => Object.assign(new Error(msg), { friendly: true });
const portOf = cfg => +cfg.port || (cfg.secure === 'implicit' ? 990 : 21);
// a line break inside a value would let it send its own FTP commands
const clean = (v, what) => { const s = String(v == null ? '' : v); if (/[\r\n\0]/.test(s)) throw say(`The ${what} can’t contain line breaks.`); return s; };

class Client {
  constructor(cfg) {
    this.cfg = cfg; this.host = clean(cfg.host, 'server address').trim(); this.port = portOf(cfg);
    this.tlsOpts = { servername: net.isIP(this.host) ? undefined : this.host, rejectUnauthorized: cfg.certificate !== 'any' };
    this.buf = ''; this.lines = []; this.replies = []; this.waiters = []; this.error = null;
  }
  attach(sock) {
    this.sock = sock;
    sock.setTimeout(TIMEOUT, () => this.abort(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
    sock.on('data', this.onData = d => this.data(d));
    sock.on('error', e => this.abort(e));
    sock.on('close', () => this.abort(Object.assign(new Error('closed'), { code: 'CLOSED' })));
  }
  detach() { this.sock.removeAllListeners('data'); this.sock.removeAllListeners('close'); this.sock.removeAllListeners('error'); this.sock.on('error', () => {}); this.sock.setTimeout(0); }
  abort(e) { if (this.error) return; this.error = e; this.waiters.splice(0).forEach(w => w.reject(e)); }
  // replies can span several lines: "230-Welcome" ... "230 Logged in"
  data(d) {
    this.buf += d.toString('utf8');
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
      this.lines.push(line);
      const first = this.lines[0].match(/^(\d{3})([ -])/);
      if (!first) { this.lines = []; continue; }
      if (first[2] === ' ' || (this.lines.length > 1 && line.startsWith(first[1] + ' '))) {
        const reply = { code: +first[1], text: this.lines.join('\n') }; this.lines = [];
        const w = this.waiters.shift();
        w ? w.resolve(reply) : this.replies.push(reply);
      }
    }
  }
  read() {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  cmd(line) { if (this.error) return Promise.reject(this.error); this.sock.write(line + '\r\n'); return this.read(); }
  connected(sock, secure) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); }, TIMEOUT);
      const onError = e => { clearTimeout(t); reject(e); };
      sock.once(secure ? 'secureConnect' : 'connect', () => { clearTimeout(t); sock.removeListener('error', onError); resolve(sock); });
      sock.once('error', onError);
      // TLS 1.3 hands out the session after the handshake; data connections reuse it
      if (secure) sock.on('session', s => { this.tlsSession = s; });
    });
  }
  async open() {
    const mode = this.cfg.secure || 'none';
    if (!this.host) throw say('Enter the server address.');
    const sock = mode === 'implicit' ? tls.connect(Object.assign({ host: this.host, port: this.port }, this.tlsOpts)) : net.connect({ host: this.host, port: this.port });
    this.attach(await this.connected(sock, mode === 'implicit'));
    this.addr = sock.remoteAddress;
    const hello = await this.read();
    if (hello.code !== 220) throw say(`That doesn’t look like an FTP server (${hello.text.split('\n')[0]}).`);
    if (mode === 'explicit') {
      const r = await this.cmd('AUTH TLS');
      if (r.code !== 234) throw say('The FTP server doesn’t offer TLS. Choose plain FTP, or turn on FTPS on the server.');
      this.detach();
      const s = tls.connect(Object.assign({ socket: this.sock }, this.tlsOpts));
      this.attach(await this.connected(s, true));
    }
    this.secure = mode !== 'none';
    if (this.secure) { await this.cmd('PBSZ 0'); const p = await this.cmd('PROT P'); if (p.code !== 200) throw say('The FTP server refused to encrypt file transfers (PROT P).'); }
    const user = clean(this.cfg.username, 'user name') || 'anonymous';
    let r = await this.cmd('USER ' + user);
    if (r.code === 331 || r.code === 332) r = await this.cmd('PASS ' + clean(this.cfg.password, 'password'));
    if (r.code === 530 || r.code === 430) throw say('The FTP user name or password was refused.');
    if (r.code !== 230 && r.code !== 202) throw say(`The FTP server refused the sign-in: ${r.text.split('\n')[0]}`);
    r = await this.cmd('TYPE I');
    if (r.code !== 200) throw say(`The FTP server refused binary mode: ${r.text}`);
  }
  // go to the backup folder, one part at a time, making the missing parts when asked to
  async cd(path, make) {
    const p = clean(path, 'folder').trim();
    if (!p) return true;
    if (p.startsWith('/')) { const r = await this.cmd('CWD /'); if (r.code !== 250) throw say(`The FTP server refused to open / (${r.text}).`); }
    for (const part of p.split('/').filter(Boolean)) {
      let r = await this.cmd('CWD ' + part);
      if (r.code === 250) continue;
      if (!make) return false;
      r = await this.cmd('MKD ' + part);
      if (r.code !== 257) throw say(`The folder ${p} doesn’t exist on the FTP server and couldn’t be made (${r.text.split('\n')[0]}).`);
      r = await this.cmd('CWD ' + part);
      if (r.code !== 250) throw say(`Couldn’t open the folder ${p} on the FTP server (${r.text.split('\n')[0]}).`);
    }
    return true;
  }
  async passive() {
    let port;
    let r = await this.cmd('EPSV');
    const m = r.code === 229 && r.text.match(/\(([^\d])\1\1(\d+)\1\)/);
    if (m) port = +m[2];
    else {
      r = await this.cmd('PASV');
      const p = r.code === 227 && r.text.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/);
      if (!p) throw say(`The FTP server refused passive mode (${r.text.split('\n')[0]}).`);
      port = (+p[5]) * 256 + (+p[6]);
    }
    const sock = net.connect({ host: this.addr, port });
    sock.on('error', () => {});
    sock.setTimeout(TIMEOUT, () => sock.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
    return this.connected(sock, false);
  }
  // the data connection is encrypted too after PROT P, reusing the control connection's TLS session (servers check that)
  async dataStream(raw) {
    if (!this.secure) return raw;
    const s = tls.connect(Object.assign({ socket: raw, session: this.tlsSession || this.sock.getSession() }, this.tlsOpts));
    s.on('error', () => {});
    return this.connected(s, true);
  }
  async stor(name, buf) {
    const raw = await this.passive();
    const r = await this.cmd('STOR ' + clean(name, 'file name'));
    if (r.code !== 150 && r.code !== 125) { raw.destroy(); throw say(`The FTP server refused to save ${name} (${r.text.split('\n')[0]}).`); }
    const ds = await this.dataStream(raw);
    await new Promise((resolve, reject) => { ds.once('error', reject); ds.end(buf, resolve); });
    const done = await this.read();
    if (done.code !== 226 && done.code !== 250) throw say(`Saving ${name} on the FTP server failed (${done.text.split('\n')[0]}).`);
  }
  async retr(name) {
    const raw = await this.passive();
    const r = await this.cmd('RETR ' + clean(name, 'file name'));
    if (r.code === 550) { raw.destroy(); return null; }
    if (r.code !== 150 && r.code !== 125) { raw.destroy(); throw say(`The FTP server refused to send ${name} (${r.text.split('\n')[0]}).`); }
    const ds = await this.dataStream(raw);
    const chunks = [];
    await new Promise((resolve, reject) => { ds.on('data', c => chunks.push(c)); ds.once('end', resolve); ds.once('close', resolve); ds.once('error', reject); });
    const done = await this.read();
    if (done.code !== 226 && done.code !== 250) throw say(`Reading ${name} from the FTP server failed (${done.text.split('\n')[0]}).`);
    return Buffer.concat(chunks);
  }
  close() {
    if (!this.sock) return;
    try { if (!this.error) this.sock.write('QUIT\r\n'); } catch (e) { /* closing anyway */ }
    this.error = this.error || Object.assign(new Error('closed'), { code: 'CLOSED' });
    this.sock.end(); setTimeout(() => this.sock.destroy(), 500).unref();
  }
}

async function session(cfg, fn) {
  const c = new Client(cfg);
  try { await c.open(); return await fn(c); }
  catch (e) { throw friendly(e, cfg); }
  finally { c.close(); }
}

export const ftp = {
  label: 'FTP / FTPS',
  fields: [
    { key: 'host', label: 'Server', type: 'text', secret: false, placeholder: 'ftp.example.com', hint: '' },
    { key: 'port', label: 'Port', type: 'text', secret: false, placeholder: '21', hint: 'Empty: 21, or 990 for implicit TLS.' },
    { key: 'secure', label: 'Encryption', type: 'select', secret: false, placeholder: '', hint: 'Plain FTP sends your password and plan unencrypted: use it only inside your home network.',
      options: [{ value: 'explicit', label: 'FTPS, explicit TLS (recommended)' }, { value: 'implicit', label: 'FTPS, implicit TLS' }, { value: 'none', label: 'Plain FTP (not encrypted)' }] },
    { key: 'certificate', label: 'Certificate', type: 'select', secret: false, placeholder: '', hint: 'Home servers (a NAS, for example) often have a self-signed certificate.',
      options: [{ value: 'check', label: 'Check the certificate' }, { value: 'any', label: 'Accept any certificate' }] },
    { key: 'username', label: 'User name', type: 'text', secret: false, placeholder: '', hint: '' },
    { key: 'password', label: 'Password', type: 'password', secret: true, placeholder: '', hint: '' },
    { key: 'path', label: 'Folder', type: 'text', secret: false, placeholder: 'money-timeline', hint: 'Made at the first backup if it doesn’t exist.' },
  ],
  // all files of one backup over a single sign-in
  putAll: (cfg, files) => session(cfg, async c => { await c.cd(cfg.path, true); for (const f of files) await c.stor(f.name, Buffer.from(f.text, 'utf8')); }),
  put(cfg, name, text) { return this.putAll(cfg, [{ name, text }]); },
  get: (cfg, name) => session(cfg, async c => { if (!(await c.cd(cfg.path, false))) return null; const b = await c.retr(name); return b ? b.toString('utf8') : null; }),
  test: cfg => session(cfg, async c => { await c.cd(cfg.path, true); }),
};
