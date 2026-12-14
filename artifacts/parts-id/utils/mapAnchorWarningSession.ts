export type MapAnchorWarningSession = {
  isSignedIn: boolean | undefined;
  userId: string | null | undefined;
  dismissed: boolean;
  startedAt: number | null;
};

/**
 * Keeps Map warning state only while the Clerk identity and sign-in state stay
 * unchanged. Signing out and back into the same account starts a fresh session.
 */
export function resetMapAnchorWarningForSessionChange(
  current: MapAnchorWarningSession,
  nextIdentity: Pick<MapAnchorWarningSession, "isSignedIn" | "userId">,
): MapAnchorWarningSession {
  if (
    current.isSignedIn === nextIdentity.isSignedIn &&
    current.userId === nextIdentity.userId
  ) {
    return current;
  }

  return { ...nextIdentity, dismissed: false, startedAt: null };
}
