# Clerk production cutover

## Preserve careers

The game uses Google sign-in and stores careers in Neon. [Clerk changes user IDs across instances](https://clerk.com/docs/guides/development/migrating/clerk-to-clerk). The save API keeps the original database key for returning players. It uses the Google provider ID verified by Clerk on the server. User-entered names, email addresses, request bodies and client metadata never establish ownership.

On 2026-12-21 both original careers were copied into the restricted Neon table `diner_recovery.clerk_snapshot_v1`. Both matched the source JSON and timestamps. Keep that snapshot unchanged. The table `diner_recovery.google_owners_v1` holds separate reservations. The production API binds a reservation on first verified Google sign-in. It reads the current `player_saves` row, including newer purchases. A second Clerk ID cannot claim a bound row. Android uses the stable original ID for its local profile too.

Before switching, confirm the old game shows **Synced** on the source devices. Have players finish any shift they want to carry over. Unfinished shifts and unsigned guest careers are device-local. Keep the existing app and browser storage intact. Reconcile any new development users since the snapshot before directing players to production.

Run this read-only check in Neon before cutover. Both missing counts must be zero. Changes to the live saves since the snapshot are expected.

```sql
SELECT count(*) AS careers,
  count(*) FILTER (WHERE o.user_id IS NULL) AS missing_reservations,
  count(*) FILTER (WHERE s.user_id IS NULL OR s.google_hash <> o.google_hash) AS missing_backups
FROM public.player_saves p
LEFT JOIN diner_recovery.google_owners_v1 o USING (user_id)
LEFT JOIN diner_recovery.clerk_snapshot_v1 s USING (user_id);
```

## Configure and rehearse

1. Use a domain with DNS control. Follow [Clerk deployment](https://clerk.com/docs/guides/development/deployment/production) to provision production, verify DNS and configure Dizzys Diner branding. Configure Google using a dedicated web OAuth client and the exact redirect URI shown by production Clerk. Enable Google sign-up and sign-in. A returning player needs the original verified Google identity. An email-only login cannot claim a reservation.
2. Create a public PKCE client in production Clerk with `com.mrleefy.dizzysdiner://auth/callback` and scopes `profile email offline_access`. Use its public ID for the Vercel server variable `CLERK_ANDROID_CLIENT_ID`. Configure the matching live `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. Remove any conflicting `VITE_CLERK_PUBLISHABLE_KEY` override. Keep secrets in protected settings.
3. Test on the owned domain against an isolated Neon branch with the reservation tables before switching live traffic. The API automatically enables the lookup with a live Clerk secret. Use the same production Clerk instance for rehearsal and release. Confirm the original Google account loads the right balance, stars, upgrades and outfits. Test a second account, a cold launch and an offline purchase followed by sync. Do not copy rehearsal writes back to live.
4. Build Android with both Gradle properties, using the production Clerk issuer origin without a trailing slash and the public PKCE client ID. The API origin in `DinerAccountPlugin.java` must serve the matching backend without redirects. Older test builds require an update and fresh login. Confirm the browser returns to the correct app and a fresh install recovers a career.
5. Take a fresh database restore point immediately before switching. Keep the original save keys and development Clerk instance. Coordinate the new domain, production-only Vercel settings, web redeploy and Android update. Retest recovery and a full sync in both directions. Do not retire the previous installation until confirmed.

## Rollback

If sign-in or ownership fails, stop the rollout and restore the prior deployment with its matching development settings. Keep the latest `player_saves` rows. Never bulk-restore the snapshot over newer careers. Compare the affected row to its snapshot and subsequent purchases before any manual repair.
