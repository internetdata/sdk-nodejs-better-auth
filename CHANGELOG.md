# Changelog

What each release changed for you, newest first. Each line is a commit's summary, linked to its full description and diff.

## 1.0.12 - 2026-12-30

### Features

- Require @internetdata/internetdata 3.11.0: an async ipSelector is awaited, changing an answer no longer changes the cached one, a base URL with an @ past its host is refused, and allowBots knows three more crawlers ([`647817f`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/647817f39c422a6b375ac012ba6f1cf49a162e5a))

## 1.0.11 - 2026-12-29

### Fixes

- Check a forwarded address with a port wherever it stands in the chain ([`12c1134`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/12c11347622838d69e06d032f209355d783dcc75))
- Require @internetdata/internetdata 3.10.1: an address written with its port is checked, an async skip is awaited, a base URL whose password would send the key elsewhere is refused, and allowBots knows three more crawlers ([`db41efe`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/db41efecf5988f785427bd3e517bf4948b4f9b74))

## 1.0.10 - 2026-12-28

### Features

- Require @internetdata/internetdata 3.10.0: a proxy says how it matched, a rejecting onWarn or onError no longer ends the process, and allowBots knows five more crawlers ([`538b50b`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/538b50b97dfe223ca2b8b991c554ff0d09e1ff4a))

### Fixes

- An onWarn whose promise rejects no longer ends the process ([`7c29bd6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/7c29bd6fcfee9f5ffa96b1e083fb5e56be769d5f))
- Check a forwarded address that carries its port instead of passing it ([`baac5d4`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/baac5d48100c1d301cfe5becde72aa1d5e7d4843))

## 1.0.9 - 2026-12-27

### Fixes

- Require @internetdata/internetdata 3.9.1: cached answers expire on Cloudflare Workers, a zoned address answered 404 logs nothing, and allowBots knows four more crawlers ([`16787b9`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/16787b9101973f65ed7f1460768f236f706d42aa))

## 1.0.8 - 2026-12-26

### Features

- Require @internetdata/internetdata 3.9.0: a wrong base URL is logged, a place carries its region, and allowBots knows eight more crawlers ([`ae49edd`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/ae49edd0b976a9ecdf1462f093ffc019b690699e))

### Fixes

- Keep an onWarn that throws from stopping the app or a sign-up ([`73e224b`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/73e224b2b6d6003ccf3b2c413e49914f1afcdfc6))
- Keep an onWarn that throws from stopping the app over a misspelled option ([`478d4ab`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/478d4aba0501982a5e17ea242f6652b46e10578b))

## 1.0.7 - 2026-12-25

### Fixes

- Require @internetdata/internetdata 3.8.1: a condition list entry that names nothing is refused, and allowBots knows seven more crawlers ([`af7a5d1`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/af7a5d14c8bff55453483145fc8a20e876c12dd6))

## 1.0.6 - 2026-12-24

### Features

- Require @internetdata/internetdata 3.8.0: onLookup is told when a crawler's agent was withheld, and an empty entry in a condition list no longer matches everything ([`2591e7d`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/2591e7da86d4e7ed02adedc4e102de3311913d74))

## 1.0.5 - 2026-12-24

### Features

- Require @internetdata/internetdata 3.7.0: a refused key and a failed lookup are logged, and a long User-Agent no longer gets past a block ([`1d3acb1`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/1d3acb10e8a8ebf5628d04c8c35a78c70845a9b6))
- Say when the plugin is built with no API key ([`e7728b9`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/e7728b9d56c321dd6f06408247b2fb0af95546b5))

### Fixes

- Leave a visitor's text out of the log of a failed lookup ([`41abb8e`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/41abb8e882d5a37c17495d398061ad0a26a1830e))

## 1.0.4 - 2026-12-23

### Fixes

- Require @internetdata/internetdata 3.6.3: its calls are sent under Deno too ([`614ee75`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/614ee7508cc97e9b1f73533c9737fef0712cad1d))

## 1.0.3 - 2026-12-23

### Fixes

- Require @internetdata/internetdata 3.6.2: the middleware warns once of a non-public client address, whatever the address ([`16acacc`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/16acacc5830ced000b55e94a5a51fd01c03d2d13))

## 1.0.2 - 2026-12-21

### Fixes

- Require @internetdata/internetdata 3.6.1: a NaN bound is refused when it is built ([`a4742aa`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/a4742aaf33147151b4f41f4f2f733d8f0d2efaef))
- Test corpus: six more crawler terms ([`9f52aa3`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/9f52aa3f2ae123189ee6d6a576c2fe1a19c1b0d3))
- Test corpus: six more crawler terms ([`4224348`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/42243481c97130dea36ee78274e0f507ee7aa77f))
- Test corpus: seven more crawler terms ([`8b1db23`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/8b1db233f906d0656cc1b56db7c9346aa20e7646))
- Test corpus: two more crawler terms, and seven agents that are no crawler ([`fb58e21`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/fb58e21bbbcff3ecc1d18aa470f30525b4d3cbd2))
- Test corpus: a bogon's is_place and place, and four more crawler terms ([`59782fa`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/59782fae1b7d0caf31f2333382131f24ce54cdb7))

## 1.0.1 - 2026-12-16

### Features

- Require @internetdata/internetdata 3.6.0: block on isPlace and place ([`b793e79`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/b793e79d20d0db4edddb484fb8720a172afea07d))

## 1.0.0 - 2026-12-15

### Features

- Look up each email sign-up on InternetData before Better Auth writes the user, hand its location, network and anonymity flags to `onLookup`, and refuse what `blockCondition` matches with a 403 and the code `INTERNETDATA_BLOCKED` ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Choose the Better Auth paths it checks with `paths`, `/sign-up/email` by default, a trailing `*` matching every path that starts with it ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Read the client address Better Auth itself resolves, at full length for IPv6 and at the right-most `X-Forwarded-For` entry when no proxy is trusted, or your own with `ipSelector`, `headerIpSelector` and `xffIpSelector` ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Fail open on any failed lookup, logged through Better Auth's logger and a spent quota once a minute, unless `failClosed` is set, and warn at build of an option it does not read ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
