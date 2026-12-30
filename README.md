# [<img src="https://s3.internetdata.io/internetdata-public/brand/mark.svg" alt="InternetData" height="28"/>](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=sdk-nodejs-better-auth) InternetData Better Auth Plugin

[![npm](https://img.shields.io/npm/v/internetdata-better-auth.svg)](https://www.npmjs.com/package/internetdata-better-auth)
[![license](https://img.shields.io/npm/l/internetdata-better-auth.svg)](LICENSE)

The official [Better Auth](https://www.better-auth.com) plugin for the [InternetData](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=sdk-nodejs-better-auth) API: it looks up the address behind each sign-up, where it is, which network it comes from and whether it's a VPN, a proxy, Tor or a hosting server, and refuses the ones you choose with a 403.

## Getting Started

```bash
npm install internetdata-better-auth
```

Requires Node.js 22 or newer and Better Auth 1.7 or newer. TypeScript types are included.

**Start with a free API key**, no card needed: create one in the [console](https://app.internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=sdk-nodejs-better-auth). A free key answers the basics on its organization's quota: the country, the network without its type, the hostname, and the Tor, relay and anycast flags. A paid plan answers more fields, the VPN, proxy and hosting flags among them, at the volume you need ([pricing](https://internetdata.io/pricing?utm_source=readme&utm_medium=referral&utm_campaign=sdk-nodejs-better-auth)). Past the quota, each lookup raises `quota_exceeded` until the quota resets, and the plugin lets the sign-up through and logs it ([When a lookup fails](#when-a-lookup-fails)).

```ts
import { betterAuth } from 'better-auth';
import { internetdata } from 'internetdata-better-auth';

export const auth = betterAuth({
    emailAndPassword: { enabled: true },
    plugins: [
        internetdata({
            apiKey: process.env.INTERNETDATA_API_KEY,
            blockCondition: [{ location: { country: ['CU', 'IR', 'KP'] } }, { isTor: true }],
        }),
    ],
});
```

A refused sign-up gets a `403` with the code `INTERNETDATA_BLOCKED` and the message `Access from this network is not allowed.`, which `message` replaces. No user is created. The same check runs when your server calls `auth.api.signUpEmail` with the request's headers.

## What it checks

By default only `/sign-up/email`. `paths` takes Better Auth's endpoint paths, and one ending in `*` matches every path that starts with it:

```ts
internetdata({
    apiKey: process.env.INTERNETDATA_API_KEY,
    blockCondition: { location: { country: ['CU', 'IR', 'KP'] } },
    paths: ['/sign-up/email', '/sign-in/*'],
})
```

A sign-in through a social provider is checked at `/sign-in/social`, before Better Auth knows whether the account is new, so adding it checks sign-ins as well as sign-ups.

## Blocking

A condition is written in the shape of a result, and only the members you name count:

```ts
blockCondition: { location: { country: ['CU', 'IR', 'KP'] } }        // a country, on every plan
blockCondition: [{ isTor: true }, { isRelay: true }]                  // a list is OR, on every plan
blockCondition: { asn: { type: 'education' } }                        // a school or university network
blockCondition: { isCdn: true }                                       // content delivery networks
blockCondition: [{ isVpn: true }, { isTor: true }]                    // anonymity
blockCondition: { isIspproxy: true }                                  // an ISP proxy
blockCondition: { place: { category: 'airport' } }                    // an airport's network
blockCondition: { isVpn: true, vpn: { provider: 'nordvpn' } }         // one provider
blockCondition: { dcproxy: { hits: { gte: 5 } } }                     // a numeric threshold
```

The first two work on every plan, and the rest need a paid plan.

Values match by equality, strings without regard to case, and an array means any of them. `{ gte, gt, lte, lt }` compares numbers. A member set to `false` or `null` is ignored, and a condition that constrains nothing is refused when the plugin is built, since it would refuse every sign-up.

A rule on residential proxies (`isResproxy`, `resproxy.hits`) or on hosting (`isHosting`, `asn.type`) also refuses people on iCloud Private Relay, Apple's service for iPhone and Mac users, whose addresses are often seen as both. To act on either, leave it out of `blockCondition` and decide in `onLookup`, testing `isRelay` first:

```ts
import { APIError } from 'better-auth/api';

internetdata({
    apiKey: process.env.INTERNETDATA_API_KEY,
    onLookup: ({ result }) => {
        if (!result?.isRelay && (result?.isResproxy || result?.isHosting)) {
            throw new APIError('FORBIDDEN', { message: 'Please turn off your proxy to sign up.' });
        }
    },
})
```

Without a `blockCondition` nobody is refused, and `onLookup` gets each answer to record or act on:

```ts
internetdata({
    apiKey: process.env.INTERNETDATA_API_KEY,
    onLookup: (lookup, request) => {
        console.log(request.path, lookup.ip, lookup.result?.location.country);
    },
})
```

## Where the client address comes from

By default the plugin reads the address Better Auth itself resolves, as its rate limiter does, so it follows your `advanced.ipAddress` settings. Better Auth reads `X-Forwarded-For` and takes it only when it holds one address, unless you list your proxies in `trustedProxies`, when it walks the chain from the right past them:

```ts
betterAuth({
    advanced: {
        ipAddress: {
            trustedProxies: ['10.0.0.0/8'],              // your load balancer
            // ipAddressHeaders: ['cf-connecting-ip'],   // or the header your edge writes
        },
    },
    plugins: [internetdata({ apiKey: process.env.INTERNETDATA_API_KEY, blockCondition: { isTor: true } })],
});
```

With no `trustedProxies`, a longer `X-Forwarded-For` is checked at its right-most entry, the address your nearest proxy saw, so a visitor who sends the header themselves can't skip the check. The plugin warns once when it does this; behind more than one proxy, list them in `trustedProxies`.

**Name in `ipAddressHeaders` only headers your proxy writes.** Better Auth reads them in order and takes the first that holds a single address, so a later header wins over a longer chain in an earlier one. With no `trustedProxies`, a visitor who sends an `X-Forwarded-For` of their own and fills in a later header your proxy doesn't write picks the address that is checked, and nothing warns.

An address a proxy wrote with its port, `45.83.91.1:51234` or `[2001:db8::1]:443`, is read without it. An IPv6 visitor is looked up at their full address, though Better Auth's rate limiter keys on the /64. With `disableIpTracking`, the plugin looks nothing up, lets the sign-up through and warns once. Outside production Better Auth falls back to `127.0.0.1`, a private address answered locally without a lookup.

`ipSelector` replaces Better Auth's address with your own choice:

```ts
import { headerIpSelector, xffIpSelector } from 'internetdata-better-auth';

internetdata({ ipSelector: headerIpSelector('CF-Connecting-IP') })  // behind Cloudflare
internetdata({ ipSelector: xffIpSelector({ depth: 1 }) })          // the address your nearest proxy saw
```

The header `headerIpSelector` names is read from every connection, whatever your proxy settings, so name it only when your edge is the one way in: let only its published address ranges reach the app, or have your own proxy drop the header from every other connection. Otherwise a visitor who reaches the app directly picks the address that gets looked up.

The left-most `X-Forwarded-For` entry is whatever the visitor sent, so `xffIpSelector()` without a `depth` is only safe when an edge you control overwrites the header.

## When a lookup fails

A lookup that fails (a network error, a timeout, a refused key, a spent quota, an outage of ours) lets the sign-up through. It is logged through Better Auth's logger at most once a minute, however many sign-ups it fails, naming its kind and never the address or anything the visitor sent: a refused key and a spent quota at error level, a network failure, a server error and a rate limit as warnings. A `bad_request` isn't logged, since a visitor can cause one. `failClosed: true` refuses the sign-up instead. A lookup holds the request for at most 2.5 seconds (`timeoutMs`) and is not retried (`retries`).

With no `apiKey`, or a blank one, and no `client` of your own, the plugin says so once when it is created, through `onWarn` or `console.warn`: lookups then run on the small quota your server's own address has, with the basic fields alone.

Each answer is cached per address for the client's default time, so a burst of sign-ups from one address makes one lookup. Pass `client` to share an existing `InternetData` client and its cache.

An option the plugin does not read, such as `blockConditon` or `block_condition`, does nothing, so it is reported when the plugin is created, through `onWarn` or `console.warn` without one, naming the option it may have meant.

## Absent is not false

The basics, what a free key answers, leave out `isVpn`, `isHosting`, `isCdn`, the five proxy flags, `isBot`, `company`, `abuse`, and the paid members inside `location` and `asn`, such as `location.city` and `asn.type`. A field the answer leaves out is `undefined`, never `false`, and a condition on it never matches: the plugin warns once, naming it (`onMissingField`, `'throw'` to make it an error, `'ignore'` to say nothing).

## Other Libraries

There are official InternetData client libraries available for many languages including PHP, Python, Go, Java, and Ruby. See our GitHub at https://github.com/internetdata for more.

## About InternetData

Geolocation, anonymity, ownership, network, service and domain data for any IP address, AS or domain, by API or as databases you download.

[<picture><source media="(prefers-color-scheme: dark)" srcset="https://s3.internetdata.io/internetdata-public/brand/logo-dark.svg"><img src="https://s3.internetdata.io/internetdata-public/brand/logo.svg" alt="InternetData" height="40"/></picture>](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=sdk-nodejs-better-auth)

## License

This project is licensed under the [MIT License](LICENSE).
