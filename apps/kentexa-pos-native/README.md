# KenteXa POS — native Android migration

## Status

This is the implementation workspace for replacing the current Trusted Web Activity
(TWA) wrapper in `android-pos/` with a React Native Android application.

The existing TWA remains unchanged and is still the safe release candidate until the
native application has passed the POS regression suite and is explicitly promoted.

## Confirmed backend native-client contract

The backend already supports a native client. This is not a new API design:

- Send `x-kentexa-client: app` on native authentication requests.
- Login: `POST /auth/login` with the existing login DTO and a stable device ID.
- OTP verification: `POST /auth/verify-otp`; the response includes the existing access token,
  user, active context and available roles.
- For native requests, the backend returns the refresh credential in
  `x-kentexa-refresh`. Store it only in platform secure storage.
- Refresh: `POST /auth/refresh` with `x-kentexa-client: app` and
  `x-kentexa-refresh: <securely stored credential>`. Persist the rotated credential from
  the response header and the new access token from the response body.
- Restore identity: `GET /auth/me`, then `GET /auth/roles`.
- Switch active role: `POST /auth/switch-role`; persist the rotated refresh credential
  returned in the response header.
- Logout: `POST /auth/logout` with the native refresh header and bearer access token,
  then clear both credentials locally.

Never place the refresh credential, access token, cashier PIN, or cashier PIN proof in
logs, analytics, crash reports, AsyncStorage, or source control. Use secure platform
storage for credentials. Use a stable per-install device ID, not an account identifier.

## Native POS requirements

1. Native account login and OTP flows using the backend contract above.
2. Restore the exact active role context and business/workspace before enabling checkout.
3. Explicit role switching; do not infer a business from a stale cached profile.
4. Native POS screens: checkout, product search/catalogue, cart, payment, receipt,
   stock, debts, cashier switching, shifts and today's sales.
5. Persistent local database for catalogue snapshots, parked carts and queued sales.
6. Every queued sale is scoped to user, account role, workspace, seller/business profile
   and cashier/till. Never replay a sale when the current identity does not match.
7. Idempotent sale submission using the existing client sale ID contract.
8. Network-aware sync with visible waiting/failed states and explicit recovery.
9. Android system back handling and safe app lifecycle recovery.
10. No production migration or change to the current TWA while the native app is being built.

## Implementation sequence

- [ ] Establish Expo / React Native project and Android build configuration.
- [ ] Implement secure token and refresh-credential storage.
- [ ] Implement API client with native-client headers and credential rotation.
- [ ] Implement login, OTP, session restoration and role switching.
- [ ] Implement business/till context binding.
- [ ] Implement local database and scoped offline sale queue.
- [ ] Port POS workflows and connect existing backend endpoints.
- [ ] Port and extend POS regression tests for native behavior.
- [ ] Build signed Android App Bundle using the existing registered upload key.
- [ ] Internal testing, device verification and controlled release.

## Security and release gates

- The current upload key must be reused; do not generate or substitute a key.
- Do not change the Play application ID: `com.kentexa.pos`.
- Do not upload or publish a bundle until signing identity is verified.
- No secrets or signing material belong in this repository.
- The native app must not send offline sales across account/business/cashier scopes.
