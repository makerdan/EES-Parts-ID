/**
 * Admin Inbox Screen
 *
 * Lists all contact messages submitted by users. Tapping a row expands it
 * and marks it read. Shows an unread count in the header.
 * Admin-only — redirects to tabs if not authenticated.
 *
 * Route: /admin-inbox
 */
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useApiHealth } from "@/contexts/ApiHealthContext";
import { useApp } from "@/contexts/AppContext";
import { useColors } from "@/hooks/useColors";
import { shouldRedirectNonAdmin } from "@/utils/adminGuard";
import { API_BASE } from "@/utils/apiBase";
import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithAuth } from "@/utils/appAuth";
import { useTrackScreen } from "@/utils/useTrackScreen";

type MessageRow = {
  id: number;
  senderToken: string;
  subject: string;
  body: string;
  createdAt: string;
  readAt: string | null;
};

const MARK_READ_ERROR_MESSAGE =
  "Could not mark message as read. It remains unread. Please try again.";

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function MessageItem({
  row,
  colors,
  adminToken,
  onMarkRead,
  accessRef,
  onExpired,
}: {
  row: MessageRow;
  colors: ReturnType<typeof useColors>;
  adminToken: string;
  onMarkRead: (id: number) => void;
  accessRef: React.RefObject<boolean>;
  onExpired: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [readError, setReadError] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  useEffect(() => () => { controllerRef.current?.abort(); }, []);
  const isUnread = !row.readAt;

  const markRead = async () => {
    if (!accessRef.current || busyRef.current) return;
    busyRef.current = true;
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const response = await fetchWithAuth(`${API_BASE}/contact/${row.id}/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
      }, DEFAULT_FETCH_TIMEOUT_MS);
      if (response.status === 401) {
        accessRef.current = false;
        onExpired();
        return;
      }
      if (controller.signal.aborted || !accessRef.current) return;
      if (!response.ok) throw new Error(`Server error ${response.status}`);
      onMarkRead(row.id);
      setReadError(false);
    } catch {
      if (!controller.signal.aborted && accessRef.current) setReadError(true);
    } finally {
      busyRef.current = false;
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const handlePress = () => {
    setExpanded((v) => !v);
    if (isUnread) void markRead();
  };

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`${row.subject}, ${isUnread ? "unread" : "read"} message, ${expanded ? "collapse" : "expand"} message`}
      accessibilityHint={
        isUnread
          ? "Expanding this message will mark it as read."
          : "Activates to expand or collapse this message."
      }
      accessibilityState={{ expanded }}
      style={[
        styles.row,
        {
          backgroundColor: colors.card,
          borderColor: isUnread ? colors.primary + "55" : colors.border,
          borderLeftWidth: isUnread ? 3 : 1,
        },
      ]}
    >
      <View style={styles.rowHeader}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.subjectRow}>
            {isUnread ? (
              <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
            ) : null}
            <Text
              style={[styles.subject, { color: colors.foreground, fontFamily: isUnread ? "Inter_700Bold" : "Inter_600SemiBold" }]}
              numberOfLines={expanded ? undefined : 1}
            >
              {row.subject}
            </Text>
          </View>
          <Text style={[styles.sender, { color: colors.mutedForeground }]}>
            {row.senderToken === "anonymous" ? "Anonymous" : row.senderToken} · {timeAgo(row.createdAt)}
          </Text>
        </View>
        <Feather
          name={expanded ? "chevron-up" : "chevron-down"}
          size={15}
          color={colors.mutedForeground}
        />
      </View>
      {expanded ? (
        <>
          <Text style={[styles.body, { color: colors.foreground, borderTopColor: colors.border }]}>
            {row.body}
          </Text>
          {readError ? (
            <View style={[styles.readError, { backgroundColor: colors.destructive + "12" }]}>
              <Text
                style={[styles.readErrorText, { color: colors.destructive }]}
                accessibilityRole="alert"
              >
                {MARK_READ_ERROR_MESSAGE}
              </Text>
              <View style={styles.readErrorActions}>
                <Pressable
                  onPress={() => void markRead()}
                  accessibilityRole="button"
                  accessibilityLabel="Retry marking message as read"
                  style={[styles.readErrorButton, { borderColor: colors.destructive }]}
                >
                  <Text style={[styles.readErrorButtonText, { color: colors.destructive }]}>
                    Retry
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setReadError(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss mark as read error"
                  style={styles.dismissErrorButton}
                >
                  <Text style={[styles.dismissErrorText, { color: colors.mutedForeground }]}>
                    Dismiss
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </>
      ) : null}
    </Pressable>
  );
}

export default function AdminInboxScreen() {
  "use no memo";

  useTrackScreen("Admin Inbox");
  const colors = useColors();
  const router = useRouter();
  const { isAdmin, adminToken, isLoading } = useApp();

  const [rows, setRows] = useState<Array<MessageRow>>([]);
  const { reportNetworkFailure } = useApiHealth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const accessRef = useRef(false);
  const expiredTokenRef = useRef<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const versionRef = useRef(0);
  React.useLayoutEffect(() => {
    accessRef.current = !isLoading && isAdmin && Boolean(adminToken) && adminToken !== expiredTokenRef.current;
  }, [adminToken, isAdmin, isLoading]);
  useEffect(() => {
    if (accessRef.current) return;
    versionRef.current++;
    requestRef.current?.abort();
  }, [isLoading, isAdmin, adminToken]);
  useEffect(() => () => { versionRef.current++; requestRef.current?.abort(); }, []);

  const unreadCount = rows.filter((r) => !r.readAt).length;

  const fetchMessages = useCallback(async (isRefresh = false) => {
    if (!adminToken || !accessRef.current) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const version = ++versionRef.current;
    const active = () => version === versionRef.current && !controller.signal.aborted && accessRef.current;
    await Promise.resolve().then(() => fetchWithAuth(`${API_BASE}/contact`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
      }, DEFAULT_FETCH_TIMEOUT_MS)).then(async (res) => {
      if (res.status === 401) {
        expiredTokenRef.current = adminToken;
        accessRef.current = false;
        requestRef.current?.abort();
        setRows([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (!active() || res.status === 401) return;
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = (await res.json()) as Array<MessageRow>;
      if (active()) setRows(data);
    }).catch((err: unknown) => {
      if (!active()) return;
      if (err instanceof TypeError) reportNetworkFailure();
      const message = err instanceof Error ? err.message : "Failed to load inbox";
      if (isRefresh) setRefreshError(message);
      else setError(message);
    }).finally(() => {
      if (active()) {
        if (isRefresh) setRefreshing(false);
        else setLoading(false);
      }
    });
  }, [adminToken, reportNetworkFailure]);

  const [inboxScope, setInboxScope] = useState({ adminToken: null as string | null, isLoading: !isLoading, isAdmin });
  if (inboxScope.adminToken !== adminToken || inboxScope.isLoading !== isLoading || inboxScope.isAdmin !== isAdmin) {
    setInboxScope({ adminToken, isLoading, isAdmin });
    setRows([]);
    setLoading(!isLoading && isAdmin && Boolean(adminToken));
    setRefreshing(false);
    setError(null);
    setRefreshError(null);
  }
  const requestMessages = (isRefresh = false) => {
    if (isRefresh) { setRefreshing(true); setRefreshError(null); }
    else { setLoading(true); setError(null); }
    void fetchMessages(isRefresh);
  };
  useEffect(() => {
    if (shouldRedirectNonAdmin(isLoading, isAdmin)) {
      router.replace("/(tabs)");
      return;
    }
    if (!isLoading && isAdmin) {
      void fetchMessages();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, adminToken, isAdmin, fetchMessages, router]);

  const handleMarkRead = useCallback((id: number) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, readAt: new Date().toISOString() } : r))
    );
  }, []);
  const handleExpired = useCallback(() => {
    expiredTokenRef.current = adminToken;
    accessRef.current = false;
    versionRef.current++;
    requestRef.current?.abort();
    setLoading(false);
    setRefreshing(false);
  }, [adminToken]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back">
          <Feather name="arrow-left" size={20} color={colors.foreground} />
        </Pressable>
        <View style={styles.headerCenter}>
          <View style={styles.titleRow}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>User Inbox</Text>
            {unreadCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>
                  {unreadCount}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
            {rows.length} message{rows.length !== 1 ? "s" : ""}
          </Text>
        </View>
        <Pressable
          onPress={() => requestMessages(true)}
          style={styles.refreshBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh inbox"
          accessibilityState={{ busy: refreshing }}
        >
          <Feather name="refresh-cw" size={17} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={[styles.errorText, { color: colors.destructive }]}>⚠ {error}</Text>
          <Pressable onPress={() => requestMessages()} style={[styles.retryBtn, { borderColor: colors.border }]}>
            <Text style={[styles.retryText, { color: colors.primary }]}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.list}
          removeClippedSubviews={true}
          maxToRenderPerBatch={10}
          windowSize={10}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => requestMessages(true)}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListHeaderComponent={
            refreshError ? (
              <View
                style={[styles.refreshError, { backgroundColor: colors.destructive + "12" }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <Text style={[styles.refreshErrorText, { color: colors.destructive }]}>
                  Could not refresh the inbox. Your loaded messages are still shown.
                </Text>
                <Pressable
                  onPress={() => requestMessages(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Retry inbox refresh"
                  style={[styles.refreshRetryBtn, { borderColor: colors.destructive }]}
                >
                  <Text style={[styles.refreshRetryText, { color: colors.destructive }]}>
                    Retry
                  </Text>
                </Pressable>
              </View>
            ) : undefined
          }
          renderItem={({ item }) =>
            adminToken ? (
              <MessageItem
                row={item}
                colors={colors}
                adminToken={adminToken}
                onMarkRead={handleMarkRead}
                accessRef={accessRef}
                onExpired={handleExpired}
              />
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                No messages yet.{"\n"}Users can contact you from the Reference screen.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  backBtn: { padding: 4 },
  refreshBtn: { padding: 4 },
  headerCenter: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  badge: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 20,
    alignItems: "center",
  },
  badgeText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12 },
  errorText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
  retryBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 20, paddingVertical: 8 },
  retryText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  refreshError: {
    borderRadius: 8,
    padding: 10,
    marginBottom: 4,
    gap: 8,
  },
  refreshErrorText: { fontSize: 12, fontFamily: "Inter_600SemiBold", lineHeight: 18 },
  refreshRetryBtn: { alignSelf: "flex-start", borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  refreshRetryText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  list: { flexGrow: 1, padding: 12, gap: 8 },
  row: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  rowHeader: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  subjectRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  unreadDot: { width: 7, height: 7, borderRadius: 3.5, flexShrink: 0 },
  subject: { flex: 1, fontSize: 14, lineHeight: 20 },
  sender: { fontSize: 11, fontFamily: "Inter_400Regular" },
  body: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 21,
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: 1,
  },
  readError: { borderRadius: 8, padding: 10, gap: 8 },
  readErrorText: { fontSize: 12, fontFamily: "Inter_600SemiBold", lineHeight: 18 },
  readErrorActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  readErrorButton: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  readErrorButtonText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  dismissErrorButton: { paddingVertical: 6 },
  dismissErrorText: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
