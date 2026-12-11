# History-preserving identity relinking

## Approved scope
The owner approved preparing this fix in the workspace after a read-only
production investigation. No publishing, production writes, role changes,
approval changes, or authentication-policy changes are authorized.

## Design
Add `onUpdate: "cascade"` to the existing user-history foreign key referencing
the user's Clerk ID. Retain its primary key and `onDelete: "cascade"`.
PostgreSQL then moves the history key atomically with the parent key update;
history contents and the user's role/status remain unchanged.

This uses the existing Drizzle development schema and managed Publish schema
diff. Do not add production migration scripts, startup DDL, or build-time DDL.
Preserve historical migrations unchanged.

## Alternatives
- Selected: update cascade on the existing relationship, with no auth code change.
- Application-level copy/delete would duplicate database integrity logic and
  introduce more failure paths; not needed.
- Deleting history or changing approval would lose data or fail to fix the cause;
  rejected.

## Regression coverage
Extend the existing history integration suite. Seed an approved admin profile
with all history collections, authenticate a different Clerk ID whose mocked
profile has the same email, and assert the actual auth route returns approved.
Check the profile's role/status and history contents survive at the new key,
old keys disappear, another user's history is untouched, and account-delete
cascade still works. Also check pending/banned users do not gain approval.

## Review
This records the exact design approved in chat. Executor review found no
placeholders, additional dependencies, or scope changes. No separate review was
selected.
