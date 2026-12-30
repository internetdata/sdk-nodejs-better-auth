// The plugin inside a real Better Auth instance on the memory adapter, driven through `auth.handler` as an
// HTTP request and through `auth.api` as a server-side call.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, test } from 'node:test';

import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { InternetData } from '@internetdata/internetdata';

import { BLOCKED_CODE, headerIpSelector, internetdata } from '../dist/index.js';

const data = JSON.parse(readFileSync(new URL('../testdata/testdata.json', import.meta.url), 'utf8'));
// Served answers from the lookup corpus: the free plan's basics, and a paid plan's.
const FREE = data.lookup.find((c) => c.name === 'free-answer').body;
const PAID = data.lookup.find((c) => c.name === 'paid-full-shape').body;
const PUBLIC_IP = '45.83.91.1';
const PROXY_IP = '203.0.113.7';
const BASE_URL = 'http://localhost:3000';
const require = createRequire(import.meta.url);
const VERSION = require('../package.json').version;
const BASE_VERSION = require('@internetdata/internetdata/package.json').version;
const realFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = realFetch;
});

// A client whose every answer is `body`, or whatever `answer` returns, recording the addresses it was asked.
function stubClient(body = PAID, answer = undefined) {
    const asked = [];
    const client = new InternetData({
        cache: false,
        retries: 0,
        fetch: async (input) => {
            const url = new URL(typeof input === 'string' ? input : input.url);
            const ip = decodeURIComponent(url.pathname.slice(1));
            asked.push(ip);
            if (answer !== undefined) {
                return answer(ip);
            }
            return new Response(JSON.stringify({ ...body, ip: ip }), {
                status: 200, headers: { 'content-type': 'application/json' },
            });
        },
    });
    return { client: client, asked: asked };
}

function makeAuth(plugin, advanced = {}) {
    const db = { user: [], session: [], account: [], verification: [] };
    const logs = [];
    const auth = betterAuth({
        baseURL: BASE_URL,
        secret: 'a-test-secret-that-is-at-least-32-characters-long',
        database: memoryAdapter(db),
        emailAndPassword: { enabled: true },
        advanced: advanced,
        logger: {
            log: (level, message) => {
                logs.push({ level: level, message: message });
            },
        },
        plugins: [plugin],
    });
    return { auth: auth, db: db, logs: logs };
}

let n = 0;
async function signUp(auth, headers = { 'x-forwarded-for': PUBLIC_IP }) {
    n += 1;
    const res = await auth.handler(new Request(`${BASE_URL}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE_URL, ...headers },
        body: JSON.stringify({ email: `user${n}@example.com`, password: 'correct-horse-battery', name: 'User' }),
    }));
    return { status: res.status, body: await res.json().catch(() => null) };
}

async function signIn(auth, headers = { 'x-forwarded-for': PUBLIC_IP }) {
    const res = await auth.handler(new Request(`${BASE_URL}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE_URL, ...headers },
        body: JSON.stringify({ email: 'nobody@example.com', password: 'correct-horse-battery' }),
    }));
    return { status: res.status };
}

test('a VPN sign-up is refused with 403 and its code, and no user is made', async () => {
    const { client, asked } = stubClient();
    const { auth, db } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    const res = await signUp(auth);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, BLOCKED_CODE);
    assert.equal(res.body.message, 'Access from this network is not allowed.');
    assert.deepEqual(asked, [PUBLIC_IP]);
    assert.equal(db.user.length, 0);
});

test('a clean sign-up goes through and makes the user', async () => {
    const { client, asked } = stubClient({ ...PAID, is_vpn: false });
    const { auth, db } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    const res = await signUp(auth);
    assert.equal(res.status, 200);
    assert.deepEqual(asked, [PUBLIC_IP]);
    assert.equal(db.user.length, 1);
});

test('the message is yours to set', async () => {
    const { client } = stubClient();
    const { auth } = makeAuth(internetdata({
        client: client, blockCondition: { isVpn: true }, message: 'Turn off your VPN to sign up.',
    }));
    const res = await signUp(auth);
    assert.equal(res.status, 403);
    assert.equal(res.body.message, 'Turn off your VPN to sign up.');
});

test('without a blockCondition nobody is refused, and onLookup sees each answer', async () => {
    const { client } = stubClient();
    const seen = [];
    const { auth, db } = makeAuth(internetdata({
        client: client,
        onLookup: (lookup, request) => {
            seen.push({ ip: lookup.ip, isVpn: lookup.result?.isVpn, path: request.path });
        },
    }));
    const res = await signUp(auth);
    assert.equal(res.status, 200);
    assert.equal(db.user.length, 1);
    assert.deepEqual(seen, [{ ip: PUBLIC_IP, isVpn: true, path: '/sign-up/email' }]);
});

test('sign-in is not checked by default, and is with paths', async () => {
    const first = stubClient();
    const plain = makeAuth(internetdata({ client: first.client, blockCondition: { isVpn: true } }));
    assert.equal((await signIn(plain.auth)).status, 401);
    assert.deepEqual(first.asked, []);

    const second = stubClient();
    const wide = makeAuth(internetdata({
        client: second.client, blockCondition: { isVpn: true }, paths: ['/sign-up/email', '/sign-in/*'],
    }));
    assert.equal((await signIn(wide.auth)).status, 403);
    assert.deepEqual(second.asked, [PUBLIC_IP]);
});

test('a path not starting with a slash is refused when the plugin is built', () => {
    assert.throws(() => internetdata({ paths: ['sign-up/email'] }), /must start with "\/"/);
});

test('a blockCondition that constrains nothing is refused when the plugin is built', () => {
    assert.throws(() => internetdata({ blockCondition: { isVpn: false } }), /constrains nothing/);
});

// A key it does not read did nothing: a misspelled `blockCondition` blocked nobody without a word.
// Better Auth's logger is not up when the plugin is built: `onWarn` takes the warning, else `console.warn`.
test('a key the plugin does not read warns once when it is built, naming the options', () => {
    const warned = [];
    internetdata({ apiKey: 'key', blockConditon: { isVpn: true }, onWarn: (message) => warned.push(message) });
    assert.deepEqual(warned, [
        'internetdata: unknown option "blockConditon", which does nothing. The options are allowBots, '
        + 'apiKey, baseUrl, blockCondition, cache, client, failClosed, ipSelector, message, onError, '
        + 'onLookup, onMissingField, onWarn, paths, retries, skip, timeoutMs.',
    ]);
});

test('without an onWarn the warning goes to console.warn', (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    internetdata({ apiKey: 'key', blockConditon: { isVpn: true } });
    assert.equal(warn.mock.callCount(), 1);
    assert.match(warn.mock.calls[0].arguments[0], /^internetdata: unknown option "blockConditon"/);
});

test('every option it reads, paths, message and onLookup included, warns nothing when it is built', () => {
    const warned = [];
    internetdata({
        client: stubClient().client,
        apiKey: 'key',
        baseUrl: 'https://example.test',
        cache: false,
        timeoutMs: 1000,
        retries: 0,
        ipSelector: () => PUBLIC_IP,
        blockCondition: { isVpn: true },
        failClosed: false,
        allowBots: false,
        onMissingField: 'warn',
        skip: () => false,
        onWarn: (message) => warned.push(message),
        onError: () => {},
        paths: ['/sign-up/email'],
        message: 'No.',
        onLookup: () => {},
    });
    assert.deepEqual(warned, []);
});

test('a failed lookup lets the sign-up through and is logged as a warning, once however many fail', async () => {
    const { client } = stubClient(undefined, () => {
        throw new TypeError('fetch failed');
    });
    const { auth, db, logs } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    for (let i = 0; i < 3; i++) {
        assert.equal((await signUp(auth)).status, 200);
    }
    assert.equal(db.user.length, 3);
    const lines = logs.filter((l) => l.message.includes('raised network'));
    assert.equal(lines.length, 1, JSON.stringify(logs));
    assert.equal(lines[0].level, 'warn');
    assert.match(lines[0].message, /let through/);
});

// A visitor writes the header an address can come from, so no line repeats it, nor an error's message, which
// quotes it.
test('a failed lookup\'s log holds no text a visitor wrote: no zone, no odd text, no error message', async () => {
    const { client } = stubClient(undefined, () => new Response(JSON.stringify({ error: 'forged-answer' }), {
        status: 503, headers: { 'content-type': 'application/json' },
    }));
    const { auth, logs } = makeAuth(internetdata({
        client: client, blockCondition: { isVpn: true }, ipSelector: headerIpSelector('x-client-ip'),
    }));
    for (const ip of ['2606:4700:4700::1111%forged-zone', 'forged-text', PUBLIC_IP]) {
        assert.equal((await signUp(auth, { 'x-client-ip': ip })).status, 200);
    }
    const text = logs.map((l) => l.message).join('\n');
    assert.ok(!/forged|2606:4700|45\.83/.test(text), text);
    assert.match(text, /server_error/);
});

// Built with no key and no client, every lookup is on the server's own small quota, so it is said.
test('no API key is warned of once when the plugin is built, and never for a client of yours', () => {
    for (const apiKey of [undefined, '', '  ']) {
        const warned = [];
        internetdata({ apiKey: apiKey, onWarn: (message) => warned.push(message) });
        assert.equal(warned.length, 1, `${JSON.stringify(apiKey)}: ${warned.join('; ')}`);
        assert.match(warned[0], /no API key is set/);
    }
    for (const options of [{ apiKey: 'key' }, { client: stubClient().client }]) {
        const warned = [];
        internetdata({ ...options, onWarn: (message) => warned.push(message) });
        assert.deepEqual(warned, []);
    }
});

test('an onWarn that throws stops neither the build without a key nor a sign-up', async (t) => {
    const printed = t.mock.method(console, 'error', () => {});
    const broken = () => {
        throw new TypeError('no logger');
    };
    const { auth, db } = makeAuth(internetdata({ onWarn: broken, blockCondition: { isVpn: true } }));
    assert.equal(printed.mock.callCount(), 1);
    assert.equal((await signUp(auth, { 'x-forwarded-for': '10.0.0.1' })).status, 200);
    assert.equal(db.user.length, 1);
});

test('an onWarn whose promise rejects ends nothing, at the build or at a sign-up', async (t) => {
    const printed = t.mock.method(console, 'error', () => {});
    const broken = async () => {
        throw new TypeError('the log store is down');
    };
    internetdata({ apiKey: 'key', blockConditon: { isVpn: true }, onWarn: broken });
    const { auth, db } = makeAuth(internetdata({ onWarn: broken, blockCondition: { isVpn: true } }));
    assert.equal((await signUp(auth, { 'x-forwarded-for': '10.0.0.1' })).status, 200);
    await new Promise((r) => setImmediate(r));
    assert.equal(db.user.length, 1);
    // The unread key, the missing API key and the private address.
    assert.equal(printed.mock.callCount(), 3);
});

test('an onWarn that throws does not stop the build over a key the plugin does not read', (t) => {
    const printed = t.mock.method(console, 'error', () => {});
    const broken = () => {
        throw new TypeError('no logger');
    };
    internetdata({ apiKey: 'key', blockConditon: { isVpn: true }, onWarn: broken });
    assert.equal(printed.mock.callCount(), 1);
    assert.match(printed.mock.calls[0].arguments[0], /^internetdata: unknown option "blockConditon"/);
});

test('failClosed refuses the sign-up when the lookup fails', async () => {
    const { client } = stubClient(undefined, () => {
        throw new TypeError('fetch failed');
    });
    const { auth, db } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true }, failClosed: true }));
    const res = await signUp(auth);
    assert.equal(res.status, 403);
    assert.equal(db.user.length, 0);
});

test('a spent quota lets the sign-up through, logged at error level, and is not retried', async () => {
    const { client, asked } = stubClient(undefined, () => new Response(
        JSON.stringify({ error: 'quota_exceeded', message: 'quota exceeded' }),
        { status: 429, headers: { 'content-type': 'application/json' } },
    ));
    const { auth, db, logs } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    const res = await signUp(auth);
    assert.equal(res.status, 200);
    assert.equal(db.user.length, 1);
    assert.deepEqual(asked, [PUBLIC_IP]);
    // The core writes the line, once a minute, through the logger the plugin hands it: Better Auth's.
    const lines = logs.filter((l) => /quota_exceeded/.test(l.message));
    assert.equal(lines.length, 1, JSON.stringify(logs));
    assert.equal(lines[0].level, 'error');
});

// `is_place` and `place` are a paid plan's: a condition on either refuses a place's public address and passes any
// other visitor, and on the basics, which lack both, it passes with a warning.
test('a sign-up from a place is refused on isPlace and place.category, and any other visitor goes through', async () => {
    const place = data.lookup.find((c) => c.name === 'paid-every-detail').body;
    assert.equal(place.is_place, true);
    for (const blockCondition of [{ isPlace: true }, { place: { category: 'airport' } }]) {
        const { client, asked } = stubClient(place);
        const { auth, db } = makeAuth(internetdata({ client: client, blockCondition: blockCondition }));
        const res = await signUp(auth);
        assert.equal(res.status, 403, JSON.stringify(blockCondition));
        assert.equal(res.body.code, BLOCKED_CODE);
        assert.deepEqual(asked, [PUBLIC_IP]);
        assert.equal(db.user.length, 0);

        const passing = makeAuth(internetdata({ client: stubClient(PAID).client, blockCondition: blockCondition }));
        assert.equal((await signUp(passing.auth)).status, 200, JSON.stringify(blockCondition));
        assert.equal(passing.db.user.length, 1);
    }
    const hotel = makeAuth(internetdata({
        client: stubClient(place).client, blockCondition: { place: { category: 'hotel' } },
    }));
    assert.equal((await signUp(hotel.auth)).status, 200);

    const warnings = [];
    const basics = makeAuth(internetdata({
        client: stubClient(FREE).client, blockCondition: { isPlace: true }, onWarn: (message) => warnings.push(message),
    }));
    assert.equal((await signUp(basics.auth)).status, 200);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /isPlace/);
});

test('a free key\'s answer without is_vpn matches no isVpn condition', async () => {
    const { client, asked } = stubClient(FREE);
    const seen = [];
    const { auth, db } = makeAuth(internetdata({
        client: client,
        blockCondition: { isVpn: true },
        onMissingField: 'ignore',
        onLookup: (lookup) => {
            seen.push(lookup);
        },
    }));
    const res = await signUp(auth);
    assert.equal(res.status, 200);
    assert.equal(db.user.length, 1);
    assert.deepEqual(asked, [PUBLIC_IP]);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].result.isVpn, undefined);
    assert.equal(seen[0].blocked, false);
});

test('the address is Better Auth\'s own: one X-Forwarded-For entry, or past trustedProxies', async () => {
    const one = stubClient({ ...PAID, is_vpn: false });
    const plain = makeAuth(internetdata({ client: one.client }));
    await signUp(plain.auth, { 'x-forwarded-for': PUBLIC_IP });
    assert.deepEqual(one.asked, [PUBLIC_IP]);

    const chain = stubClient({ ...PAID, is_vpn: false });
    const trusted = makeAuth(internetdata({ client: chain.client }), {
        ipAddress: { trustedProxies: [`${PROXY_IP}/32`] },
    });
    await signUp(trusted.auth, { 'x-forwarded-for': `1.1.1.1, ${PUBLIC_IP}, ${PROXY_IP}` });
    assert.deepEqual(chain.asked, [PUBLIC_IP]);

    const header = stubClient({ ...PAID, is_vpn: false });
    const edge = makeAuth(internetdata({ client: header.client }), {
        ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    });
    await signUp(edge.auth, { 'cf-connecting-ip': PUBLIC_IP, 'x-forwarded-for': '1.1.1.1' });
    assert.deepEqual(header.asked, [PUBLIC_IP]);
});

test('an X-Forwarded-For the visitor sent is no way past the check: a chain is checked at its right-most entry', async () => {
    const { client, asked } = stubClient();
    const { auth, db, logs } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    // What one appending proxy forwards for a visitor who sent no X-Forwarded-For, then for one who sent 1.1.1.1.
    assert.equal((await signUp(auth, { 'x-forwarded-for': PUBLIC_IP })).status, 403);
    assert.equal((await signUp(auth, { 'x-forwarded-for': `1.1.1.1, ${PUBLIC_IP}` })).status, 403);
    assert.equal((await signUp(auth, { 'x-forwarded-for': `1.1.1.1, ${PUBLIC_IP}` })).status, 403);
    assert.equal(db.user.length, 0);
    assert.deepEqual(asked, [PUBLIC_IP, PUBLIC_IP, PUBLIC_IP]);
    const chainWarnings = logs.filter((l) => l.level === 'warn' && l.message.includes('right-most'));
    assert.equal(chainWarnings.length, 1, JSON.stringify(logs));
});

// Through 1.0.9 such an entry was looked up as it stood, which is no address, so the sign-up passed unchecked.
test('a right-most entry carrying its port is checked at its address, and one holding none is warned of', async () => {
    const { client, asked } = stubClient();
    const { auth, logs } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    for (const hop of [`${PUBLIC_IP}:51234`, '[2606:4700:4700::1111]:443', '[2606:4700:4700::1001]']) {
        assert.equal((await signUp(auth, { 'x-forwarded-for': `1.1.1.1, ${hop}` })).status, 403, hop);
    }
    assert.deepEqual(asked, [PUBLIC_IP, '2606:4700:4700::1111', '2606:4700:4700::1001']);

    assert.equal((await signUp(auth, { 'x-forwarded-for': '1.1.1.1, unknown' })).status, 200);
    assert.equal(asked.length, 3);
    assert.ok(logs.some((l) => l.message.includes('could not resolve a client address')), JSON.stringify(logs));
});

test('a port is left off a lone entry and behind trusted proxies too', async () => {
    const { client, asked } = stubClient();
    const lone = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    const trusted = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }), {
        ipAddress: { trustedProxies: [`${PROXY_IP}/32`] },
    });
    assert.equal((await signUp(lone.auth, { 'x-forwarded-for': `${PUBLIC_IP}:51234` })).status, 403);
    for (const chain of [`${PUBLIC_IP}:51234, ${PROXY_IP}`, `1.1.1.1, ${PUBLIC_IP}, ${PROXY_IP}:443`]) {
        assert.equal((await signUp(trusted.auth, { 'x-forwarded-for': chain })).status, 403, chain);
    }
    assert.deepEqual(asked, [PUBLIC_IP, PUBLIC_IP, PUBLIC_IP]);
    assert.equal(lone.logs.some((l) => l.message.includes('more than one address')), false, JSON.stringify(lone.logs));
});

// A second header is one the visitor may have written themselves.
test('a chain whose right-most entry holds no address is not passed over for another header\'s chain', async () => {
    const { client, asked } = stubClient();
    const { auth } = makeAuth(internetdata({ client: client, failClosed: true, blockCondition: { isVpn: true } }), {
        ipAddress: { ipAddressHeaders: ['x-forwarded-for', 'x-client-ip'] },
    });
    const res = await signUp(auth, { 'x-forwarded-for': '1.1.1.1, unknown', 'x-client-ip': '1.1.1.1, 8.8.8.8' });
    assert.equal(res.status, 403);
    assert.deepEqual(asked, []);
});

test('an IPv6 visitor is looked up at their own address, not the /64 Better Auth keys its rate limiter on', async () => {
    const { client, asked } = stubClient();
    const { auth } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    const res = await signUp(auth, { 'x-forwarded-for': '2001:1600:18:20a::192' });
    assert.equal(res.status, 403);
    // Better Auth writes an IPv6 address out in full, and the client sends every spelling as its canonical text.
    assert.deepEqual(asked, ['2001:1600:18:20a::192']);
});

test('a selector of yours replaces Better Auth\'s address', async () => {
    const { client, asked } = stubClient();
    const { auth } = makeAuth(internetdata({
        client: client, blockCondition: { isVpn: true }, ipSelector: headerIpSelector('CF-Connecting-IP'),
    }));
    const res = await signUp(auth, { 'cf-connecting-ip': PUBLIC_IP });
    assert.equal(res.status, 403);
    assert.deepEqual(asked, [PUBLIC_IP]);
});

test('a server-side auth.api call is checked from the headers it is given', async () => {
    const { client, asked } = stubClient();
    const { auth, db } = makeAuth(internetdata({ client: client, blockCondition: { isVpn: true } }));
    await assert.rejects(
        auth.api.signUpEmail({
            body: { email: 'server@example.com', password: 'correct-horse-battery', name: 'Server' },
            headers: new Headers({ 'x-forwarded-for': PUBLIC_IP }),
        }),
        (err) => err.status === 'FORBIDDEN' && err.body?.code === BLOCKED_CODE,
    );
    assert.deepEqual(asked, [PUBLIC_IP]);
    assert.equal(db.user.length, 0);
});

test('every lookup names this plugin first in its User-Agent, then the SDK', async () => {
    const agents = [];
    globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        agents.push(request.headers.get('user-agent'));
        return new Response(JSON.stringify({ ...PAID, ip: PUBLIC_IP }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const { auth } = makeAuth(internetdata({ apiKey: 'test-key', cache: false, blockCondition: { isVpn: true } }));
    const res = await signUp(auth);
    assert.equal(res.status, 403);
    assert.deepEqual(agents, [`internetdata-better-auth/${VERSION} internetdata-nodejs/${BASE_VERSION}`]);
});

// Built exactly as the README builds it: an API key from the environment, the README's condition, and no database,
// which Better Auth then keeps in memory. Every other test passes a client or a key of its own, so none could see
// the plugin fail to start, or send no key, the README's way.
test('builds as the README does, with the key set and unset', async () => {
    const TOR_IP = '45.83.91.2';
    const sent = [];
    globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        assert.equal(url.hostname, 'api.internetdata.io');
        sent.push({ path: url.pathname, auth: request.headers.get('authorization') });
        const ip = decodeURIComponent(url.pathname.slice(1));
        return new Response(JSON.stringify({ ...FREE, ip: ip, is_tor: ip === TOR_IP }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const names = ['INTERNETDATA_API_KEY', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'];
    const saved = names.map((name) => [name, process.env[name]]);
    process.env.BETTER_AUTH_SECRET = 'a-test-secret-that-is-at-least-32-characters-long';
    process.env.BETTER_AUTH_URL = BASE_URL;
    try {
        for (const key of ['readme-key', undefined]) {
            if (key === undefined) {
                delete process.env.INTERNETDATA_API_KEY;
            } else {
                process.env.INTERNETDATA_API_KEY = key;
            }
            sent.length = 0;

            const auth = betterAuth({
                emailAndPassword: { enabled: true },
                plugins: [
                    internetdata({
                        apiKey: process.env.INTERNETDATA_API_KEY,
                        blockCondition: [{ location: { country: ['CU', 'IR', 'KP'] } }, { isTor: true }],
                    }),
                ],
            });

            assert.equal((await signUp(auth, { 'x-forwarded-for': PUBLIC_IP })).status, 200, `key ${key}`);
            const refused = await signUp(auth, { 'x-forwarded-for': TOR_IP });
            assert.equal(refused.status, 403, `key ${key}`);
            assert.equal(refused.body.code, BLOCKED_CODE);
            const authorization = key === undefined ? null : `Bearer ${key}`;
            assert.deepEqual(sent, [PUBLIC_IP, TOR_IP].map((ip) => ({ path: `/${ip}`, auth: authorization })));
        }
    } finally {
        for (const [name, value] of saved) {
            if (value === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = value;
            }
        }
    }
});

// Plain JavaScript can pass an `async` ipSelector. What it resolves to is checked, and one that rejects fails the
// request, so no user is made for a visitor nobody looked up.
test('an async ipSelector is waited for, and one that rejects fails the sign-up', async () => {
    const { client, asked } = stubClient(PAID);
    const visit = async (ipSelector) => {
        const { auth, db } = makeAuth(internetdata({ client: client, ipSelector: ipSelector, blockCondition: { isVpn: true } }));
        const res = await signUp(auth);
        assert.equal(db.user.length, 0);
        return res.status;
    };
    assert.equal(await visit(async () => PUBLIC_IP), 403);
    assert.equal(await visit(async () => {
        throw new Error('edge down');
    }), 500);
    assert.equal(await visit(() => Promise.reject(undefined)), 500);
    assert.deepEqual(asked, [PUBLIC_IP]);
});
