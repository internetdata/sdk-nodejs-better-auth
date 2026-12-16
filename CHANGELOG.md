# Changelog

What each release changed for you, newest first. Each line is a commit's summary, linked to its full description and diff.

## 1.0.1 - 2026-12-16

### Features

- Require @internetdata/internetdata 3.6.0: block on isPlace and place ([`b793e79`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/b793e79d20d0db4edddb484fb8720a172afea07d))

## 1.0.0 - 2026-12-15

### Features

- Look up each email sign-up on InternetData before Better Auth writes the user, hand its location, network and anonymity flags to `onLookup`, and refuse what `blockCondition` matches with a 403 and the code `INTERNETDATA_BLOCKED` ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Choose the Better Auth paths it checks with `paths`, `/sign-up/email` by default, a trailing `*` matching every path that starts with it ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Read the client address Better Auth itself resolves, at full length for IPv6 and at the right-most `X-Forwarded-For` entry when no proxy is trusted, or your own with `ipSelector`, `headerIpSelector` and `xffIpSelector` ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
- Fail open on any failed lookup, logged through Better Auth's logger and a spent quota once a minute, unless `failClosed` is set, and warn at build of an option it does not read ([`aa6fed6`](https://github.com/internetdata/sdk-nodejs-better-auth/commit/aa6fed68fddf16c946915f4991a233130afae393))
