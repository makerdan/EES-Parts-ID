# Concurrent inventory field saves

## Approved scope

Keep the independent Size and Expanded Description saves safe when both are
in flight for the same inventory item. The approved approach preserves
concurrency and merges each successful field patch into the latest item state
before reconciling the editor and inventory caches. Save Details remains a
separate action and is not used to route either field save.

## Design

Each save continues to send its existing field-specific request. On success,
apply only the committed field to the latest item reference, not to the
request-start item snapshot. Use that merged item for cache reconciliation so
either response order preserves both committed values. Apply the same rule in
the edit screen and the item-details editor wherever independent saves reconcile
the current item and cached inventory.

Request validation, error handling, save status, drafts, API contracts, and
Save Details behavior remain unchanged. Failed requests do not merge an
uncommitted field. No request serialization, UI redesign, or backend change is
included.

## Alternatives

- **Selected:** keep requests concurrent and merge successful field patches
  into the latest item. This preserves independent saves while preventing stale
  snapshots from dropping another committed field.
- Serializing the requests would avoid overlap but would delay the second save
  and would not meet the simultaneous-save requirement.
- Merging only cache updates would leave the editor item vulnerable, while
  updating only the editor would leave cached inventory vulnerable.

## Regression hardening

In the rendered edit workflow, start Size and Expanded Description saves
together; resolve their responses in both possible orders. Assert the final
editor item and cached inventory contain both committed values, and assert the
two requests use their dedicated endpoints without invoking Save Details.

## Dependencies and release

No dependencies, environment variables, migrations, or external services are
added. Validation remains in the existing Parts ID test suites.
