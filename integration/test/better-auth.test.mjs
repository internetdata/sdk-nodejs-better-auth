// The published package, in a real Better Auth instance, against the live API: keyless on prod and staging, and
// on staging with the CI key.
//
// The unit suite stubs the transport, so it proves the wiring and nothing about the artifact a stranger
// installs: a `files` list shipping no `dist`, an export map a consumer cannot resolve, or a release that never
// landed all pass it. It also cannot prove that the API key reaches the wire, because a stub answers the same
// either way.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { internetdata } from 'internetdata-better-auth';

import { skipForNoKey, stagingKey } from '../lib/key.mjs';

const STAGING_API = 'https://api-staging.internetdata.io';
const APP_URL = 'http://localhost:3000';

// A stable hosting address, sent as the client address through a selector rather than through Better Auth's own
// header handling, so the test is about the lookup.
const PROBE = '146.70.116.130';

// A sign-up function for one Better Auth instance with the plugin built from `options`, answering the status
// and what `onLookup` saw.
function signUps(options) {
    const lookups = [];
    const auth = betterAuth({
        baseURL: APP_URL,
        secret: 'a-test-secret-that-is-at-least-32-characters-long',
        database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
        emailAndPassword: { enabled: true },
        logger: { disabled: true },
        plugins: [internetdata({
            ipSelector: () => PROBE,
            ...options,
            onLookup: (lookup) => {
                lookups.push(lookup);
            },
        })],
    });
    let n = 0;
    return async () => {
        n += 1;
        const res = await auth.handler(new Request(`${APP_URL}/api/auth/sign-up/email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: APP_URL },
            body: JSON.stringify({ email: `i${n}@example.com`, password: 'correct-horse-battery', name: 'I' }),
        }));
        const lookup = lookups.at(-1);
        return {
            status: res.status,
            ip: lookup?.ip ?? null,
            error: lookup?.error?.kind ?? null,
            errorStatus: lookup?.error?.status ?? null,
            country: lookup?.result?.location.country ?? null,
            members: Object.keys(lookup?.result?.raw ?? {}).sort(),
        };
    };
}

for (const [env, baseUrl] of [['prod', undefined], ['staging', STAGING_API]]) {
    const where = baseUrl === undefined ? {} : { baseUrl: baseUrl };

    test(`${env}: a keyless lookup is handed to onLookup, and refuses on its country`, async () => {
        const res = await signUps(where)();
        assert.equal(res.status, 200, 'with no condition the plugin must never refuse a sign-up');
        assert.equal(res.error, null, `lookup failed: ${res.error}`);
        assert.equal(res.ip, PROBE);
        assert.match(res.country, /^[A-Z]{2}$/);
        assert.ok(res.members.includes('location'), 'location is on every plan');
        assert.ok(!res.members.includes('is_vpn'), 'is_vpn is paid, so absent without a key');

        const country = res.country;
        const refused = await signUps({ ...where, blockCondition: { location: { country: country } } })();
        assert.equal(refused.status, 403, `a condition on ${country} must refuse it`);

        const other = country === 'AT' ? 'DE' : 'AT';
        const passed = await signUps({ ...where, blockCondition: { location: { country: other } } })();
        assert.equal(passed.status, 200, `a condition on ${other} must not refuse ${country}`);
    });
}

// Only a key that reached the API can be refused, so this is what proves the option is sent: a free plan's
// answer reads the same as one without a key.
test('staging: a made-up key reaches the wire, and is refused', async () => {
    const res = await signUps({ baseUrl: STAGING_API, apiKey: 'not-a-key' })();
    assert.equal(res.status, 200, 'a refused key fails open');
    assert.equal(res.error, 'unauthorized', 'the key never reached the wire');
    assert.equal(res.errorStatus, 401);
    assert.deepEqual(res.members, []);
});

// The CI key's organization is on the free plan: its lookup is answered or, once its quota is used, fails as
// quota_exceeded. Which one a run sees depends on what has been used.
test('staging: the CI key is answered, or its quota is spent', { skip: skipForNoKey() }, async () => {
    const res = await signUps({ baseUrl: STAGING_API, apiKey: stagingKey() })();
    assert.equal(res.status, 200);
    if (res.error === null) {
        assert.ok(res.members.includes('location'), 'location is on every plan');
        return;
    }
    assert.equal(res.error, 'quota_exceeded', `lookup failed: ${res.error}`);
    assert.deepEqual(res.members, [], 'a spent quota is attached to nothing');
});

test('an unreachable API fails open', async () => {
    // A reserved name that resolves to nothing, so this exercises a transport failure rather than an error
    // response.
    const res = await signUps({
        baseUrl: 'https://api.invalid.internetdata.example',
        blockCondition: { location: { country: 'AT' } },
        timeoutMs: 2000,
    })();
    assert.equal(res.status, 200, 'an outage of ours must not take the customer down');
    assert.ok(res.error !== null, 'and the reason must be on the lookup');
});
