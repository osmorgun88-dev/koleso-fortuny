#!/bin/bash
set -euo pipefail
umask 022
test "$(id -u)" = 0
for cmd in git sudo visudo python3 ssh-keygen; do command -v "$cmd" >/dev/null; done
test "$(systemctl show -p User --value koleso-fortuny)" = www-data
test -f /var/lib/koleso-fortuny/wheel.sqlite
test -f /etc/ssh/ssh_host_ed25519_key.pub
key=/root/github-wheel.pub
ssh-keygen -lf "$key"
pub=$(awk 'NR==1 && $1=="ssh-ed25519"{print $1,$2}' "$key")
test -n "$pub"
home=/var/lib/deploywheel
if id deploywheel >/dev/null 2>&1; then
  test -f "$home/.wheel-managed" || { echo 'Account already exists'; exit 1; }
else
  test ! -e "$home"
  useradd --system --no-create-home --home-dir "$home" --shell /bin/sh deploywheel
  install -d -m755 -o root -g root "$home"
  touch "$home/.wheel-managed"
fi
install -d -m755 -o root -g root "$home/.ssh"
tmp=$(mktemp -d /root/wheel-setup.XXXXXXXX)
cat >"$tmp/deploy" <<'PY'
#!/usr/bin/python3 -I
import sys, subprocess as sp, tempfile, pathlib, shutil, re, time, fcntl, json, urllib.request
P=pathlib.Path
sha=sys.stdin.readline(64).strip()
if len(sys.argv)!=1 or not re.fullmatch('[a-f0-9]{40}',sha): sys.exit('Invalid revision')
work=P('/var/www/koleso-fortuny')
service='koleso-fortuny.service'
data=P('/var/lib/koleso-fortuny')
lock=open('/run/deploy-wheel.lock','w')
fcntl.flock(lock,fcntl.LOCK_EX)
def run(*args):
 return sp.check_output(args,timeout=90).decode().strip()
def ctl(action):
 run('systemctl',action,service)
def health(new):
 for i in range(20):
  try:
   with urllib.request.urlopen('http://127.0.0.1:3000/api/config',timeout=2) as r:
    conf=json.load(r)
   if 'settings' in conf and (not new or ('rev' in conf and conf['admin']==False)):return
  except Exception:pass
  time.sleep(.5)
 raise RuntimeError('Health check failed')
if not (data/'wheel.sqlite').is_file() or work.resolve()!=work or not work.is_dir():sys.exit('Unexpected VPS paths')
with tempfile.TemporaryDirectory(dir='/root') as tmp:
 src=P(tmp)/'repo'
 run('git','clone','--depth=1','--single-branch','--branch','main','https://github.com/osmorgun88-dev/koleso-fortuny.git',src)
 if run('git','-C',src,'rev-parse','HEAD')!=sha: sys.exit('Not current main')
 app=src/'koleso-fortuny-site'
 items=['server.js','package.json','public']
 if app.is_symlink() or any(x.is_symlink() for x in app.rglob('*')):sys.exit('Unexpected link')
 for f in ['server.js','package.json','public/index.html','public/admin.html','public/app.js','public/admin.js']:
  if not (app/f).is_file():sys.exit('Missing '+f)
 backup=P(tempfile.mkdtemp(prefix='wheel-backup-',dir='/root'))
 print('Backup:',backup,flush=True)
 ctl('stop')
 moved=[]
 try:
  shutil.copytree(data,backup/'database',symlinks=True)
  shutil.copy2('/etc/koleso-fortuny.env',backup/'settings.env')
  for name in items:
   shutil.move(work/name,backup/name)
   moved.append(name)
   if name=='public':shutil.copytree(app/name,work/name)
   else:shutil.copy2(app/name,work/name)
  ctl('start')
  health(True)
 except BaseException:
  ctl('stop')
  for name in reversed(moved):
   if (work/name).exists():shutil.move(work/name,backup/('failed-'+name))
   shutil.move(backup/name,work/name)
  ctl('start')
  health(False)
  raise
 print('OK',sha)
PY
python3 -m py_compile "$tmp/deploy"
install -m755 "$tmp/deploy" /usr/local/sbin/deploy-wheel
cat >"$tmp/gate" <<'SH'
#!/bin/sh
set -eu
if [ "${SSH_ORIGINAL_COMMAND:-}" = check ]; then echo "KEY OK"; exit 0; fi
printf '%s\n' "${SSH_ORIGINAL_COMMAND:-}" | /usr/bin/sudo -n /usr/local/sbin/deploy-wheel
SH
install -m755 "$tmp/gate" /usr/local/bin/wheel-gate
echo 'deploywheel ALL=(root) NOPASSWD: /usr/local/sbin/deploy-wheel ""' >"$tmp/rule"
visudo -cf "$tmp/rule"
install -m440 "$tmp/rule" /etc/sudoers.d/deploywheel
printf 'restrict,command="/usr/local/bin/wheel-gate" %s\n' "$pub" >"$tmp/key"
install -m644 "$tmp/key" "$home/.ssh/authorized_keys"
echo 'SETUP OK'
awk '{print "157.22.192.221",$1,$2}' /etc/ssh/ssh_host_ed25519_key.pub
