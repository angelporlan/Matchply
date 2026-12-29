import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
const [action, path] = process.argv.slice(2);
const data = readFileSync(0);
if (action === 'seal') {
  if (!data.toString('utf8').trimEnd().endsWith('["complete"]')) throw Error('Incomplete snapshot');
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,nonce);
  const blob = Buffer.concat([nonce,cipher.update(gzipSync(data)),cipher.final(),cipher.getAuthTag()]);
  writeFileSync(path,key,{mode:0o600,flag:'wx'});
  process.stdout.write(blob);
} else if (action === 'open' && !process.stdout.isTTY) {
  const decipher = createDecipheriv('aes-256-gcm',readFileSync(path),data.subarray(0,12));
  decipher.setAuthTag(data.subarray(-16));
  process.stdout.write(gunzipSync(Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()])));
} else throw Error('Use seal or redirect open to a trusted pipe');
