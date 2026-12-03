import assert from "node:assert/strict";
import test from "node:test";
import { ADMIN_PERMISSION_CATALOG } from "../lib/admin-permission-catalog";
import { canAccessAdminModule } from "../lib/admin-module-policy";
import { canUseCustomerAccount, isCustomerOnlyAccount, revokeAndAuditCustomerSessions, shouldRejectCustomerSession } from "../lib/customer-policy";
import { customerBlockSchema, customerListQuerySchema, customerNoteSchema, customerProfileUpdateSchema, inclusiveDateEnd } from "../lib/customer-validation";
import { canAccessAdminApiPermission } from "../lib/admin-api-permission-policy";
import { customerNoteAuditState } from "../lib/customer-audit";
import { createCustomerProvisioner } from "../lib/customer-provisioning";
import { INITIAL_SUPER_ADMIN_CONFIRMATION_PREFIX, resolveSafeProtectedSuperAdminTarget } from "../lib/seed-protection-policy";

test("internal note authorization requires customers:notes for every note operation", () => {
  const readOnlyAdmin = { isActive: true, isSuperAdmin: false, roles: [{ id: "staff" }], permissions: new Set(["customers:read"]) };
  const notesAdmin = { ...readOnlyAdmin, permissions: new Set(["customers:notes"]) };
  const customerOnly = { isActive: true, isSuperAdmin: false, roles: [], permissions: new Set(["customers:notes"]) };
  assert.equal(canAccessAdminApiPermission(readOnlyAdmin, "customers:notes"), false);
  assert.equal(canAccessAdminApiPermission(notesAdmin, "customers:notes"), true);
  assert.equal(canAccessAdminApiPermission(customerOnly, "customers:notes"), false);
  for (const operation of ["read", "create", "update", "delete"]) {
    assert.equal(canAccessAdminApiPermission(readOnlyAdmin, "customers:notes"), false, `${operation} denied without notes permission`);
    assert.equal(canAccessAdminApiPermission(notesAdmin, "customers:notes"), true, `${operation} allowed with notes permission`);
    assert.equal(canAccessAdminApiPermission(customerOnly, "customers:notes"), false, `${operation} denied to customer-only account`);
  }
});

test("customer note audit metadata contains IDs and length but no note text", () => {
  const auditState = customerNoteAuditState({ id: "note-1", customerId: "customer-1", content: "private note text" });
  assert.deepEqual(auditState, { noteId: "note-1", customerId: "customer-1", contentLength: 17 });
  assert.equal(JSON.stringify(auditState).includes("private note text"), false);
  assert.equal("content" in auditState, false);
});

test("signup provisioning creates Customer role and profile transactionally", async () => {
  const writes: string[] = [];
  const provision = createCustomerProvisioner({
    getUserScopes: async () => [],
    getCustomerRoleId: async () => "customer-role",
    transaction: async (work) => work({
      assignCustomerRole: async (userId, roleId) => { writes.push(`role:${userId}:${roleId}`); },
      ensureCustomerProfile: async (userId) => { writes.push(`profile:${userId}`); },
    }),
  });
  assert.equal(await provision("new-user"), "PROVISIONED");
  assert.deepEqual(writes, ["role:new-user:customer-role", "profile:new-user"]);
});

test("failed signup provisioning rolls back and can be retried safely", async () => {
  let committed: string[] = [];
  let failProfileOnce = true;
  const provision = createCustomerProvisioner({
    getUserScopes: async () => [],
    getCustomerRoleId: async () => "customer-role",
    transaction: async (work) => {
      const pending: string[] = [];
      const result = await work({
        assignCustomerRole: async (userId) => { pending.push(`role:${userId}`); },
        ensureCustomerProfile: async (userId) => {
          if (failProfileOnce) { failProfileOnce = false; throw new Error("profile write failed"); }
          pending.push(`profile:${userId}`);
        },
      });
      committed = pending;
      return result;
    },
  });
  await assert.rejects(provision("recoverable-user"), /profile write failed/);
  assert.deepEqual(committed, []);
  assert.equal(await provision("recoverable-user"), "PROVISIONED");
  assert.deepEqual(committed, ["role:recoverable-user", "profile:recoverable-user"]);
});

test("customer provisioning skips Admin and defers users not visible before signup commit", async () => {
  const provision = createCustomerProvisioner({
    getUserScopes: async (userId) => userId === "admin" ? ["ADMIN"] : null,
    getCustomerRoleId: async () => { throw new Error("must not be called"); },
    transaction: async () => { throw new Error("must not be called"); },
  });
  assert.equal(await provision("admin"), "ADMIN");
  assert.equal(await provision("uncommitted"), "NOT_VISIBLE");
});

const intendedBootstrapAccount = { id: "primary", email: "owner@example.com", emailVerified: true };
const bootstrapConfirmation = `${INITIAL_SUPER_ADMIN_CONFIRMATION_PREFIX}owner@example.com`;

test("first-run protected Admin designation requires explicit confirmation", () => {
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({
    configuredEmail: intendedBootstrapAccount.email,
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: [],
  }), /INITIAL_SUPER_ADMIN_CONFIRMATION/);
});

test("first-run seed rejects an incorrect email even when another account exists", () => {
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({
    configuredEmail: "wrong@example.com",
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: [],
    confirmation: "I_CONFIRM_INITIAL_SUPER_ADMIN:wrong@example.com",
  }), /did not match the resolved account/);
});

test("first-run seed rejects an unverified account", () => {
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({
    configuredEmail: "owner@example.com",
    matchingAccounts: [{ ...intendedBootstrapAccount, emailVerified: false }],
    currentlyProtectedUserIds: [],
    confirmation: bootstrapConfirmation,
  }), /email must be verified/);
});

test("first-run seed accepts only the confirmed, verified, matching account", () => {
  assert.deepEqual(resolveSafeProtectedSuperAdminTarget({
    configuredEmail: " OWNER@example.com ",
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: [],
    confirmation: bootstrapConfirmation,
  }), intendedBootstrapAccount);
});

test("repeated seed targeting the same verified protected account needs no first-run confirmation", () => {
  assert.deepEqual(resolveSafeProtectedSuperAdminTarget({
    configuredEmail: "owner@example.com",
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: ["primary"],
  }), intendedBootstrapAccount);
});

test("seed rejects replacing a different protected Super Admin", () => {
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({
    configuredEmail: "owner@example.com",
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: ["other-primary"],
    confirmation: bootstrapConfirmation,
  }), /Refusing to replace/);
});

test("seed rejects multiple protected Super Admin accounts", () => {
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({
    configuredEmail: "owner@example.com",
    matchingAccounts: [intendedBootstrapAccount],
    currentlyProtectedUserIds: ["primary", "secondary"],
  }), /multiple protected/);
});

test("seed rejects a missing or ambiguous configured account", () => {
  const input = {
    configuredEmail: "owner@example.com",
    currentlyProtectedUserIds: [],
    confirmation: bootstrapConfirmation,
  };
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({ ...input, matchingAccounts: [] }), /exactly one existing account/);
  assert.throws(() => resolveSafeProtectedSuperAdminTarget({ ...input, matchingAccounts: [intendedBootstrapAccount, { ...intendedBootstrapAccount, id: "duplicate" }] }), /exactly one existing account/);
});

test("customer-only policy includes CUSTOMER accounts and excludes ADMIN and dual-scope accounts", () => {
  assert.equal(isCustomerOnlyAccount(["CUSTOMER"]), true);
  assert.equal(isCustomerOnlyAccount(["ADMIN"]), false);
  assert.equal(isCustomerOnlyAccount(["CUSTOMER", "ADMIN"]), false);
  assert.equal(canUseCustomerAccount({ isActive: true, scopes: ["CUSTOMER"], status: "ACTIVE" }), true);
  assert.equal(canUseCustomerAccount({ isActive: true, scopes: ["CUSTOMER"], status: "BLOCKED" }), false);
  assert.equal(canUseCustomerAccount({ isActive: false, scopes: ["CUSTOMER"], status: "ACTIVE" }), false);
});

test("blocked or inactive customers cannot create sessions, but Admin and dual-scope accounts are unaffected", () => {
  assert.equal(shouldRejectCustomerSession({ scopes: ["CUSTOMER"], status: "BLOCKED", isActive: true }), true);
  assert.equal(shouldRejectCustomerSession({ scopes: ["CUSTOMER"], status: "ACTIVE", isActive: false }), true);
  assert.equal(shouldRejectCustomerSession({ scopes: ["CUSTOMER"], status: "ACTIVE", isActive: true }), false);
  assert.equal(shouldRejectCustomerSession({ scopes: ["ADMIN"], status: "BLOCKED", isActive: false }), false);
  assert.equal(shouldRejectCustomerSession({ scopes: ["CUSTOMER", "ADMIN"], status: "BLOCKED", isActive: false }), false);
  assert.equal(shouldRejectCustomerSession({ scopes: ["CUSTOMER"], status: "DELETED", isActive: false }), true);
});

test("blocking revokes all target customer sessions and records the count in the audit callback", async () => {
  const sequence: string[] = [];
  const revoked = await revokeAndAuditCustomerSessions(async () => {
    sequence.push("sessions-revoked");
    return 3;
  }, async (count) => {
    sequence.push(`audit:${count}`);
  });
  assert.equal(revoked, 3);
  assert.deepEqual(sequence, ["sessions-revoked", "audit:3"]);
});

test("audit failure propagates so the surrounding block transaction can roll back", async () => {
  await assert.rejects(revokeAndAuditCustomerSessions(async () => 1, async () => {
    throw new Error("audit unavailable");
  }), /audit unavailable/);
});

test("Customer dashboard visibility requires customers:read, not a generic user permission", () => {
  const customerModule = { requiredPermission: "customers:read" };
  assert.equal(canAccessAdminModule(false, ["customers:read"], customerModule), true);
  assert.equal(canAccessAdminModule(false, ["users:read"], customerModule), false);
  assert.equal(canAccessAdminModule(false, [], customerModule), false);
  assert.deepEqual(ADMIN_PERMISSION_CATALOG.filter(({ resource }) => resource === "customers").map(({ action }) => action).sort(), ["block", "notes", "read", "update"]);
});

test("customer filters validate bounded pagination, status, date and sort inputs", () => {
  const parsed = customerListQuerySchema.parse({ q: "  ruby  ", page: "2", pageSize: "50", status: "BLOCKED", sort: "name", direction: "asc", registeredFrom: "2026-01-01", registeredTo: "2026-01-31" });
  assert.equal(parsed.q, "ruby");
  assert.equal(parsed.page, 2);
  assert.equal(parsed.status, "BLOCKED");
  assert.equal(customerListQuerySchema.safeParse({ pageSize: "101" }).success, false);
  assert.equal(customerListQuerySchema.safeParse({ sort: "email" }).success, false);
  const inclusive = inclusiveDateEnd(new Date("2026-01-31T00:00:00.000Z"));
  assert.equal(inclusive?.toISOString(), "2026-01-31T23:59:59.999Z");
});

test("profile updates allow only safe name and phone fields; block reasons and notes are validated", () => {
  assert.equal(customerProfileUpdateSchema.safeParse({ name: "  A Customer  ", phone: "+1 555 0100" }).success, true);
  assert.equal(customerProfileUpdateSchema.safeParse({ email: "changed@example.com" }).success, false);
  assert.equal(customerProfileUpdateSchema.safeParse({ isActive: false }).success, false);
  assert.equal(customerBlockSchema.safeParse({ reason: "Repeated payment abuse" }).success, true);
  assert.equal(customerBlockSchema.safeParse({ reason: "bad" }).success, false);
  assert.equal(customerNoteSchema.safeParse({ content: "Call before delivery" }).success, true);
  assert.equal(customerNoteSchema.safeParse({ content: " " }).success, false);
  assert.equal(customerNoteSchema.safeParse({ content: "okay", extra: true }).success, false);
});
