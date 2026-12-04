import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { beginCustomerSignOut } from "../lib/customer-signout-transition";

test("account navigation keeps stable desktop and mobile links while route feedback stays in the content area", async () => {
  const navigation = await readFile(new URL("../components/account/AccountNavigation.tsx", import.meta.url), "utf8");
  const accountLayout = await readFile(new URL("../app/(account)/layout.tsx", import.meta.url), "utf8");
  assert.match(navigation, /function AccountNavigationLink\(/);
  assert.match(navigation, /links\.map\(\(\{ href, label, icon: Icon \}\)/);
  assert.match(navigation, /links\.map\(\(\{ href, label \}\)/);
  assert.doesNotMatch(navigation, /useLinkStatus|LoaderCircle|aria-busy|pendingRef/);
  assert.match(accountLayout, /<NavigationLoadingBoundary>\{children\}<\/NavigationLoadingBoundary>/);
});

test("customer sign-out starts immediately and navigates home without waiting for the request", async () => {
  let resolveRequest!: (value: { error?: unknown }) => void;
  const events: string[] = [];
  const request = new Promise<{ error?: unknown }>((resolve) => { resolveRequest = resolve; });

  const result = beginCustomerSignOut({
    onPending: () => events.push("pending"),
    startRequest: () => {
      events.push("request");
      return request;
    },
    navigateHome: () => events.push("home"),
  });

  assert.deepEqual(events, ["pending", "request", "home"]);
  let settled = false;
  void result.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);

  resolveRequest({});
  assert.deepEqual(await result, {});
});

test("sign-out initiation errors still navigate home and remain failures", async () => {
  const events: string[] = [];
  await assert.rejects(beginCustomerSignOut({
    onPending: () => events.push("pending"),
    startRequest: () => { events.push("request"); throw new Error("network unavailable"); },
    navigateHome: () => events.push("home"),
  }), /network unavailable/);
  assert.deepEqual(events, ["pending", "request", "home"]);
});

test("sign-out failure keeps account hidden, reconciles the session, unlocks retry, and reports an error", async () => {
  const provider = await readFile(new URL("../components/providers/CustomerSignOutTransitionProvider.tsx", import.meta.url), "utf8");
  assert.match(provider, /if \(error\) throw new Error\("SIGN_OUT_FAILED"\)/);
  assert.match(provider, /window\.location\.replace\("\/"\)/);
  assert.match(provider, /authClient\.getSession\(\{ query: \{ disableCookieCache: true \} \}\)/);
  assert.match(provider, /requestLock\.current = false/);
  assert.match(provider, /setPhase\("error"\)/);
  assert.match(provider, /SignOutRecovery startSignOut=\{startSignOut\}/);
  assert.match(provider, /SignOutFailureNotice startSignOut=\{startSignOut\}/);
  assert.match(provider, /Sign-out could not be confirmed/);
  assert.match(provider, /if \(phase === "pending"\) return <LoadingScreen \/>/);
});

test("profile sign-out action disables repeat clicks while the global transition is pending", async () => {
  const profile = await readFile(new URL("../components/account/ProfileSettingsClient.tsx", import.meta.url), "utf8");
  assert.match(profile, /const \{ startSignOut, isPending: signingOut \} = useCustomerSignOut\(\)/);
  assert.match(profile, /disabled=\{busy \|\| signingOut\}/);
  assert.match(profile, /aria-busy=\{signingOut\}/);
  assert.match(profile, /onClick=\{startSignOut\}/);
});
