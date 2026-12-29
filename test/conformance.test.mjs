// The shared conformance corpus, asserted through a real Better Auth sign-up rather than against the core
// directly. The core has its own suite in the client SDK; what this adds is proof that the plugin wires it up:
// that a matching condition refuses the sign-up and a plan gap surfaces.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { InternetData } from '@internetdata/internetdata';

import { headerIpSelector, internetdata, xffIpSelector } from '../dist/index.js';

const data = JSON.parse(readFileSync(new URL('../testdata/testdata.json', import.meta.url), 'utf8'));
const BASE_URL = 'http://localhost:3000';

// The corpus speaks the wire's names so every language can read it. Only the top-level members are renamed,
// exactly as a response is: the objects under them keep their wire keys in this SDK too, so a path such as
// `location.city` renames its first segment alone.
const camel = (name) => name.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const idiomPath = (path) => path.replace(/^[^.]+/, camel);

function toIdiom(condition) {
    if (Array.isArray(condition)) {
        return condition.map(toIdiom);
    }
    return Object.fromEntries(Object.entries(condition).map(([k, v]) => [camel(k), v]));
}

function clientAnswering(body, status = 200, headers = {}, baseUrl = undefined) {
    return new InternetData({
        cache: false,
        retries: 0,
        apiKey: 'key',
        baseUrl: baseUrl,
        fetch: async () => new Response(JSON.stringify(body ?? {}), {
            status: status, headers: { 'content-type': 'application/json', ...headers },
        }),
    });
}

// A sign-up function for one Better Auth instance with the plugin built from `options`, and what its
// `onLookup` saw.
function signUps(options) {
    const lookups = [];
    const auth = betterAuth({
        baseURL: BASE_URL,
        secret: 'a-test-secret-that-is-at-least-32-characters-long',
        database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
        emailAndPassword: { enabled: true },
        logger: { disabled: true },
        plugins: [internetdata({
            ...options,
            onLookup: (lookup) => {
                lookups.push(lookup);
            },
        })],
    });
    let n = 0;
    const signUp = async (headers = {}) => {
        n += 1;
        const res = await auth.handler(new Request(`${BASE_URL}/api/auth/sign-up/email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: BASE_URL, ...headers },
            body: JSON.stringify({ email: `c${n}@example.com`, password: 'correct-horse-battery', name: 'C' }),
        }));
        return res.status;
    };
    return { signUp: signUp, lookups: lookups };
}

for (const c of data.middleware.conditions) {
    test(`corpus: ${c.name}`, async () => {
        const ip = c.bogon ?? c.body.ip;
        const warnings = [];
        const { signUp, lookups } = signUps({
            client: clientAnswering(c.body),
            ipSelector: () => ip,
            blockCondition: toIdiom(c.condition),
            onWarn: (m) => warnings.push(m),
        });
        const status = await signUp();

        assert.equal(status, c.expect.blocked ? 403 : 200, c.why);
        // A status alone passes with the plugin removed: the answer it looked up is the proof.
        assert.equal(lookups.length, 1, c.why);
        const lookup = lookups[0];
        assert.equal(lookup.ip, ip, c.why);
        assert.equal(lookup.blocked, c.expect.blocked, c.why);
        if (!c.expect.blocked) {
            assert.equal(lookup.result?.ip, ip, c.why);
            // A bogon is answered locally with every flag false; a served answer reads is_vpn as sent, absent when not.
            assert.equal(lookup.result.isVpn, c.bogon === undefined ? c.body.is_vpn : false, c.why);
        }
        const missing = c.expect.missing.map(idiomPath);
        const reported = warnings.filter((w) => w.includes('does not include'));
        assert.equal(reported.length, missing.length === 0 ? 0 : 1, c.why);
        for (const member of missing) {
            assert.ok(reported[0].includes(member), `${c.why} (${member} not named in: ${reported[0]})`);
        }
    });
}

for (const c of data.middleware.invalidConditions) {
    test(`corpus: refuses ${c.name}`, () => {
        assert.throws(
            () => internetdata({ blockCondition: toIdiom(c.condition) }),
            /constrains nothing/,
            c.why,
        );
    });
}

// A capped lookup is a failed one: nothing is attached but the error and no condition is evaluated, so it
// passes (failClosed refuses it), and it is logged at error level, naming quota_exceeded, once a minute. This
// brand's corpus names no condition for it, so any one does: a VPN condition, as the Express adapter's test uses.
test('corpus: a capped lookup is a failed lookup', async () => {
    const c = data.middleware.capped;
    const condition = c.condition ?? { isVpn: true };
    const logs = [];
    const warnings = [];
    const open = signUps({
        client: clientAnswering(c.body), ipSelector: () => c.body.ip, blockCondition: condition,
        onError: (m) => logs.push(m), onWarn: (m) => warnings.push(m),
    });
    for (let i = 0; i < 4; i++) {
        assert.equal(await open.signUp(), c.expect.failOpen === 'next' ? 200 : 403, c.why);
    }
    assert.equal(open.lookups.length, 4);
    for (const lookup of open.lookups) {
        assert.equal(lookup.result !== undefined, c.expect.attached, c.why);
        assert.equal(lookup.error?.kind, 'quota_exceeded', c.why);
        assert.equal(lookup.blocked, false, c.why);
    }
    assert.equal(logs.length, 1, `one log a minute, not one per request: ${logs.join('; ')}`);
    assert.match(logs[0], new RegExp(c.expect.log.names), c.why);
    assert.deepEqual(warnings, [], 'no condition was evaluated, so no plan gap is reported');

    const closed = signUps({
        client: clientAnswering(c.body), ipSelector: () => c.body.ip, blockCondition: condition,
        failClosed: true, onError: () => {},
    });
    assert.equal(await closed.signUp(), c.expect.failClosed === 'refuse' ? 403 : 200, c.why);
});

// A key past its quota is refused with a 429 quota_exceeded, with no Retry-After and no answer (the corpus's
// `quotaSpent`). It is a failed lookup like the capped one, so the sign-up passes (failClosed refuses it), and it
// is logged at error level, naming quota_exceeded, once a minute however many sign-ups it fails: the core logs
// it, and the plugin adds no line of its own per sign-up.
test('corpus: a spent quota is a failed lookup, logged once a minute', async () => {
    const c = data.middleware.quotaSpent;
    const ip = '45.83.91.1';
    const logs = [];
    const warnings = [];
    const open = signUps({
        client: clientAnswering(c.body, c.status, c.headers), ipSelector: () => ip,
        blockCondition: toIdiom(c.condition), onError: (m) => logs.push(m), onWarn: (m) => warnings.push(m),
    });
    for (let i = 0; i < 4; i++) {
        assert.equal(await open.signUp() === 200, c.expect.failOpen.passes, c.why);
    }
    for (const lookup of open.lookups) {
        assert.equal(lookup.result !== undefined, c.expect.failOpen.attached, c.why);
        assert.equal(lookup.error?.kind, 'quota_exceeded', c.why);
        assert.equal(lookup.error?.status, 429, c.why);
        assert.equal(lookup.blocked, false, c.why);
    }
    assert.equal(logs.length, 1, `one log a minute, not one per sign-up: ${logs.join('; ')}`);
    assert.match(logs[0], new RegExp(c.expect.log.names), c.why);
    assert.deepEqual(warnings, [], 'no condition was evaluated, so no plan gap is reported');

    const closed = signUps({
        client: clientAnswering(c.body, c.status, c.headers), ipSelector: () => ip,
        blockCondition: toIdiom(c.condition), failClosed: true, onError: () => {},
    });
    assert.equal(await closed.signUp() === 200, c.expect.failClosed.passes, c.why);
});

// The free plan's answer, for the one public address below: it lacks is_hosting, so the warning of a
// missing member has something to say after the address's.
function freeClient() {
    const body = data.lookup.find((c) => c.name === 'free-answer').body;
    return new InternetData({
        cache: false,
        retries: 0,
        fetch: async () => new Response(JSON.stringify(body), {
            status: 200, headers: { 'content-type': 'application/json' },
        }),
    });
}

// A header a visitor writes can name a different private address on every request, and any text after a
// zone, escape codes included.
test('corpus: a non-public client address warns once, named without its zone', async () => {
    const { ips, warnings: expected, zoned, why } = data.middleware.bogonWarning;
    const run = async (sent) => {
        const warnings = [];
        const { signUp, lookups } = signUps({
            client: freeClient(),
            ipSelector: headerIpSelector('x-client-ip'),
            blockCondition: { isHosting: true },
            onWarn: (m) => warnings.push(m),
        });
        for (const ip of sent) {
            assert.equal(await signUp({ 'x-client-ip': ip }), 200, why);
        }
        assert.deepEqual(lookups.map((lookup) => lookup.ip), sent, why);
        return warnings;
    };

    const warnings = await run([...ips, '45.83.91.1']);
    assert.equal(warnings.length, expected + 1, why);
    assert.ok(warnings[0].includes(`resolved the client address as ${ips[0]}, which is not a public address`), warnings[0]);
    assert.match(warnings[expected], /names isHosting/);

    const [warning, ...more] = await run([zoned.ip]);
    assert.equal(more.length, 0, why);
    assert.ok(warning.includes(`resolved the client address as ${zoned.names}, which is not a public address`), warning);
    assert.ok(!warning.includes('forged') && !warning.includes('\u001b'), warning);
});

test('the corpus is the one emitted for this repo', () => {
    assert.ok(data.middleware.conditions.length > 0, 'no middleware corpus - run emit.mjs');
    assert.ok(data.isBogon.length > 0, 'no bogon corpus - run emit.mjs');
});

// A lookup that fails lets the sign-up through, so a refused key or an outage is said, once a minute, and never
// with a word of the answer or of the request.
const FAILED = data.middleware.failedLookups;
const VISITOR = '146.70.116.130';
// A base URL of the client's own, so a line that repeats it shows.
const BASE_URL_OF_CLIENT = 'https://lookup-host.test/v9';

for (const c of FAILED.cases) {
    test(`corpus: a failed lookup, ${c.name}`, async () => {
        for (const failClosed of [false, true]) {
            const said = { warn: [], error: [] };
            const { signUp, lookups } = signUps({
                client: clientAnswering(c.body, c.status, c.headers, BASE_URL_OF_CLIENT),
                ipSelector: () => VISITOR,
                blockCondition: toIdiom(FAILED.condition),
                failClosed: failClosed,
                onWarn: (m) => said.warn.push(m),
                onError: (m) => said.error.push(m),
            });
            const passes = failClosed ? FAILED.expect.failClosed.passes : FAILED.expect.failOpen.passes;
            for (let i = 0; i < 3; i++) {
                assert.equal(await signUp({ 'user-agent': 'visitor-marker' }), passes ? 200 : 403, FAILED.why);
            }
            for (const lookup of lookups) {
                assert.equal(lookup.result !== undefined, FAILED.expect.failOpen.attached, FAILED.why);
                assert.equal(lookup.error.kind, c.log?.names ?? 'bad_request', FAILED.why);
            }
            const found = [...said.warn, ...said.error];
            if (c.log === null) {
                assert.deepEqual(found, [], FAILED.why);
                continue;
            }
            assert.equal(said[c.log.level].length, 1, `${FAILED.why} ${found.join(' | ')}`);
            assert.equal(found.length, 1, found.join(' | '));
            assert.ok(found[0].includes(c.log.names), found[0]);
            assert.ok(found[0].includes(failClosed ? 'refused' : 'let through'), found[0]);
            for (const text of [c.body.error, c.body.rc, VISITOR, 'visitor-marker']) {
                assert.ok(text === undefined || !found[0].includes(text), `${found[0]} holds ${text}`);
            }
            // The one bad_request that is said: the API answers no address with a 404, so the base URL is wrong.
            if (c.status === 404) {
                assert.match(found[0], /\b404\b/, FAILED.why);
                assert.match(found[0], /base URL/, FAILED.why);
                assert.ok(!found[0].includes(new URL(BASE_URL_OF_CLIENT).host), `${found[0]} holds the base URL`);
            }
        }
    });
}

test('corpus: no API key is warned of once, when the plugin is created', () => {
    const { keys, warnings, names, why } = data.middleware.noKey;
    for (const key of keys) {
        const warned = [];
        internetdata({ apiKey: key, onWarn: (m) => warned.push(m) });
        assert.equal(warned.length, warnings, `${why} (${JSON.stringify(key)})`);
        assert.ok(warned[0].includes(names), warned[0]);
    }
    const warned = [];
    internetdata({ client: new InternetData(), onWarn: (m) => warned.push(m) });
    assert.deepEqual(warned, [], why);
});

const LONG = data.middleware.longAgent;

for (const agent of LONG.agents) {
    test(`corpus: a long agent repeating ${JSON.stringify(agent.repeat)} is cut`, async () => {
        const full = agent.prefix + agent.repeat.repeat(agent.times);
        // A request carries bytes, and a header reads one character a byte, as a Node server hands it over.
        const header = Buffer.from(full, 'utf8').toString('latin1');
        const body = data.lookup.find((c) => c.name === 'free-answer').body;
        const sent = [];
        const client = new InternetData({
            cache: false,
            retries: 0,
            fetch: async (input) => {
                sent.push(new URL(typeof input === 'string' ? input : input.url).searchParams.get('user_agent'));
                return new Response(JSON.stringify({ ...body, ip: LONG.ip, is_vpn: true }), {
                    status: 200, headers: { 'content-type': 'application/json' },
                });
            },
        });
        const { signUp } = signUps({
            client: client, ipSelector: () => LONG.ip, blockCondition: toIdiom(LONG.condition), allowBots: true,
            onWarn: () => {},
        });

        assert.equal(await signUp({ 'user-agent': header }), LONG.expect.blocked ? 403 : 200, LONG.why);
        assert.equal(sent.length, LONG.expect.requests, LONG.why);
        const bytes = Buffer.byteLength(sent[0]);
        // Where the header is the corpus's own text, the corpus's count; where it carries its bytes, no more
        // than the same bound.
        if (header === full) {
            assert.equal(bytes, agent.sentBytes, LONG.why);
        } else {
            assert.ok(bytes <= 1024 && bytes > 1020, `${bytes} bytes sent`);
        }
        assert.ok(header.startsWith(sent[0]), LONG.why);
    });
}

// A proxy may write the visitor's address with its port. Better Auth reads no entry that has one, so the default
// is checked beside xffIpSelector().
const PORTED = data.middleware.forwardedPort;
// Better Auth writes an IPv6 address out in full, so the address handed to the app is compared as canonical text.
const canonical = (ip) => (ip?.includes(':') ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) : ip);

for (const [name, ipSelector] of [['Better Auth\'s address', undefined], ['xffIpSelector()', xffIpSelector()]]) {
    test(`corpus: a forwarded address with its port is checked without it, through ${name}`, async () => {
        const visit = async (address) => {
            const asked = [];
            const warnings = [];
            const { signUp, lookups } = signUps({
                client: new InternetData({
                    cache: false,
                    retries: 0,
                    fetch: async (input) => {
                        const url = new URL(typeof input === 'string' ? input : input.url);
                        asked.push(decodeURIComponent(url.pathname.slice(1)));
                        const body = data.lookup.find((c) => c.name === 'free-answer').body;
                        return new Response(JSON.stringify({ ...body, ip: asked.at(-1), is_vpn: true }), {
                            status: 200, headers: { 'content-type': 'application/json' },
                        });
                    },
                }),
                ipSelector: ipSelector,
                blockCondition: toIdiom(PORTED.condition),
                onWarn: (m) => warnings.push(m),
            });
            const status = await signUp({ 'x-forwarded-for': address });
            return { status: status, ip: canonical(lookups[0]?.ip), asked: asked, warnings: warnings };
        };

        for (const c of PORTED.cases) {
            const got = await visit(c.address);
            assert.equal(got.status, PORTED.expect.blocked ? 403 : 200, `${c.name}: ${PORTED.why}`);
            assert.equal(got.asked.length, PORTED.expect.requests, c.name);
            assert.equal(got.asked[0], c.asked, c.name);
            assert.equal(got.ip, c.asked, c.name);
        }
        const { asked, warnings } = await visit(PORTED.private.address);
        assert.equal(asked.length, PORTED.private.requests, PORTED.why);
        assert.equal(warnings.length, PORTED.private.warnings, warnings.join(' | '));
        assert.ok(warnings[0].includes(`resolved the client address as ${PORTED.private.names}, which`), warnings[0]);
    });
}
