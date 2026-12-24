// Web Push without a library: message encryption (RFC 8291, aes128gcm) and the VAPID signature (RFC 8292).
// Uses only WebCrypto, so it runs in Cloudflare Workers and in Node (see ../test).

const te = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' };

export const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// `p256dh` and `auth` come from the device's subscription. `fixed` ({ salt, keys }) is only for tests.
export async function encrypt(text, p256dh, auth, fixed = {}) {
  const device = unb64url(p256dh);
  const keys = fixed.keys || await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const salt = fixed.salt || crypto.getRandomValues(new Uint8Array(16));
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const deviceKey = await crypto.subtle.importKey('raw', device, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: deviceKey }, keys.privateKey, 256));

  const secret = await hkdf(unb64url(auth), shared, concat(te.encode('WebPush: info\0'), device, mine), 32);
  const contentKey = await hkdf(salt, secret, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, te.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(te.encode(text), Uint8Array.of(2))));
  // Header: salt, record size (4096), key length, our public key.
  return concat(salt, Uint8Array.of(0, 0, 16, 0, mine.length), mine, sealed);
}

// Proves to the push service that the message comes from this app.
export async function vapidHeader(endpoint, { publicKey, privateKey, subject }, now = Date.now()) {
  const pub = unb64url(publicKey);
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), d: privateKey },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
  );
  const part = (o) => b64url(te.encode(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(body));
  return `vapid t=${body}.${b64url(signature)}, k=${publicKey}`;
}
