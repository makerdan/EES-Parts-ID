/**
 *
 * Regression tests: ResultCard must render both photo-slot thumbnails when
 * imageUrl + imageUrl2 are both present, exactly one thumbnail when only one
 * photo exists, and PhotoLightbox must show navigation buttons plus dot
 * indicators when more than one URI is supplied.
 *
 * Pattern mirrors zoneOverlaySelected.test.tsx — components are imported from
 * their real source files; all native/expo dependencies are mocked inline.
 */

// Required for act() to work correctly in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { render, act } from "@testing-library/react-native";

// ─── react-native ─────────────────────────────────────────────────────────────

jest.mock("react-native", () => {
  const React = require("react");
  return require("./helpers/mapMocks").createReactNativeMock({
    Image: ({ uri, ...props }: { uri?: string; [k: string]: unknown }) =>
      React.createElement("rn-image", { uri, ...props }),
    PixelRatio: { get: () => 3 },
  });
});

// ─── @expo/vector-icons ───────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
  MaterialCommunityIcons: () => null,
}));

// ─── @react-native-async-storage/async-storage ───────────────────────────────

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem:    jest.fn().mockResolvedValue(null),
  setItem:    jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

// ─── @/components/RetryImage ─────────────────────────────────────────────────
// Rendered as a unique tag so we can count/inspect instances.

jest.mock("@/components/RetryImage", () => {
  const React = require("react");
  return {
    RetryImage: ({ uri, ...props }: { uri: string; [k: string]: unknown }) =>
      React.createElement("retry-image", { uri, ...props }),
  };
});

// ─── @/components/PartCard ───────────────────────────────────────────────────
// PartCard imports apiBase.ts at module load, which throws in Jest/Node when
// EXPO_PUBLIC_API_BASE is not set. Mock it out before ResultCard is imported.

jest.mock("@/components/PartCard", () => ({ PartCard: () => null }));

// ─── @/components/PinIcon ────────────────────────────────────────────────────

jest.mock("@/components/PinIcon", () => {
  const React = require("react");
  return {
    PinIcon: () => React.createElement("pin-icon"),
  };
});

// ─── @/hooks/useColors ───────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ─── Subjects under test ──────────────────────────────────────────────────────

import { ResultCard } from "@/components/ResultCard";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import type { SearchResult } from "@workspace/api-client-react";

// ─── Fixture helpers ──────────────────────────────────────────────────────────

function makeResult(photoOverrides: {
  imageUrl?: string;
  imageUrl3?: string;
  imageUrl4?: string;
  imageUrl5?: string;
  imageUrl2?: string;
  thumbnailUrl?: string;
  thumbnailUrl2?: string;
  thumbnailUrl3?: string;
  thumbnailUrl4?: string;
  thumbnailUrl5?: string;
}): SearchResult {
  return {
    item: {
      id: 1,
      catalog: "ABC-123",
      vendor: "ACME",
      description: "Test part",
      binLocations: ["A1"],
      ...photoOverrides,
    },
    confidence: 0.9,
  } as unknown as SearchResult;
}

// =============================================================================
// ResultCard — photo-slot thumbnail rendering
// =============================================================================

describe("ResultCard — photo slot thumbnails", () => {
  it("renders two thumbnail Pressables when both imageUrl and imageUrl2 are present", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({ imageUrl: "https://example.com/img1.jpg", imageUrl2: "https://example.com/img2.jpg" })}
        rank={0}
      />,
    );

    const pressables = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              typeof n.props.accessibilityLabel === "string" &&
              (n.props.accessibilityLabel as string).startsWith("View photo"),
      { includeSelf: true },
    );

    expect(pressables).toHaveLength(2);
    expect(pressables[0]!.props.accessibilityLabel).toBe("View photo 1 for ABC-123");
    expect(pressables[1]!.props.accessibilityLabel).toBe("View photo 2 for ABC-123");

    await result.unmount();
  });

  it("renders exactly one thumbnail Pressable when only imageUrl is present", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({ imageUrl: "https://example.com/img1.jpg" })}
        rank={0}
      />,
    );

    const pressables = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              typeof n.props.accessibilityLabel === "string" &&
              (n.props.accessibilityLabel as string).startsWith("View photo"),
      { includeSelf: true },
    );

    expect(pressables).toHaveLength(1);
    expect(pressables[0]!.props.accessibilityLabel).toBe("View photo 1 for ABC-123");

    await result.unmount();
  });

  it("uses thumbnailUrl2 as slot 2 when imageUrl2 is absent", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({ imageUrl: "https://example.com/img1.jpg", thumbnailUrl2: "https://example.com/thumb2.jpg" })}
        rank={0}
      />,
    );

    const pressables = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              typeof n.props.accessibilityLabel === "string" &&
              (n.props.accessibilityLabel as string).startsWith("View photo"),
      { includeSelf: true },
    );

    expect(pressables).toHaveLength(2);

    await result.unmount();
  });

  it("renders and opens all five photo slots in order", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({
          imageUrl: "https://example.com/img1.jpg",
          imageUrl2: "https://example.com/img2.jpg",
          imageUrl3: "https://example.com/img3.jpg",
          imageUrl4: "https://example.com/img4.jpg",
          imageUrl5: "https://example.com/img5.jpg",
        })}
        rank={0}
      />,
    );

    const previews = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
        typeof n.props.accessibilityLabel === "string" &&
        (n.props.accessibilityLabel as string).startsWith("View photo"),
      { includeSelf: true },
    );
    expect(previews.map((node) => node.props.accessibilityLabel)).toEqual([
      "View photo 1 for ABC-123",
      "View photo 2 for ABC-123",
      "View photo 3 for ABC-123",
      "View photo 4 for ABC-123",
      "View photo 5 for ABC-123",
    ]);

    await result.unmount();
  });

  it("skips missing slots without shifting thumbnail-only photo positions", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({
          imageUrl: "https://example.com/img1.jpg",
          thumbnailUrl3: "https://example.com/thumb3.jpg",
          imageUrl5: "https://example.com/img5.jpg",
        })}
        rank={0}
      />,
    );

    const previews = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
        typeof n.props.accessibilityLabel === "string" &&
        (n.props.accessibilityLabel as string).startsWith("View photo"),
      { includeSelf: true },
    );
    expect(previews.map((node) => node.props.accessibilityLabel)).toEqual([
      "View photo 1 for ABC-123",
      "View photo 3 for ABC-123",
      "View photo 5 for ABC-123",
    ]);
    const previewImages = result.root!.queryAll(
      (node) => (node.type as string) === "retry-image",
      { includeSelf: true },
    );
    expect(previewImages.map((node) => node.props.uri)).toEqual([
      "https://example.com/img1.jpg",
      "https://example.com/thumb3.jpg",
      "https://example.com/img5.jpg",
    ]);

    await result.unmount();
  });

  it("renders two RetryImage instances (one per slot) when both photos are present", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({ imageUrl: "https://example.com/img1.jpg", imageUrl2: "https://example.com/img2.jpg" })}
        rank={0}
      />,
    );

    // Find only the header-thumbnail retry-images (not inside the expanded section
    // which is not rendered by default). Both slots live inside the thumbnailRow View
    // which is inside the headerRight View.
    const images = result.root!.queryAll(
      (n) => (n.type as string) === "retry-image",
      { includeSelf: true },
    );

    // At minimum two images must be present (slot 1 + slot 2).
    // The expanded section is collapsed so only header thumbnails render.
    expect(images.length).toBeGreaterThanOrEqual(2);

    const uris = images.map((n) => n.props.uri as string);
    expect(uris).toContain("https://example.com/img1.jpg");
    expect(uris).toContain("https://example.com/img2.jpg");

    await result.unmount();
  });

  it("renders only one RetryImage when only imageUrl is present (no phantom slot)", async () => {
    const result = await render(
      <ResultCard
        result={makeResult({ imageUrl: "https://example.com/img1.jpg" })}
        rank={0}
      />,
    );

    const images = result.root!.queryAll(
      (n) => (n.type as string) === "retry-image",
      { includeSelf: true },
    );

    // Only one image in the collapsed card (no second slot, no expanded section).
    expect(images).toHaveLength(1);
    expect(images[0]!.props.uri).toBe("https://example.com/img1.jpg");

    await result.unmount();
  });
});

// =============================================================================
// PhotoLightbox — navigation buttons and dot indicators
// =============================================================================

describe("PhotoLightbox — navigation and dot indicators", () => {
  it("renders a Next button and dot indicators when two URIs are supplied", async () => {
    const result = await render(
      <PhotoLightbox
        uris={["https://example.com/img1.jpg", "https://example.com/img2.jpg"]}
        initialIndex={0}
        onClose={jest.fn()}
      />,
    );

    // Next navigation button must be present (at index 0, hasPrev=false, hasNext=true).
    const nextBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Next photo",
      { includeSelf: true },
    );
    expect(nextBtn).toHaveLength(1);

    // Prev button must NOT be present when initialIndex=0.
    const prevBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Previous photo",
      { includeSelf: true },
    );
    expect(prevBtn).toHaveLength(0);

    await result.unmount();
  });

  it("renders a Previous button when initialIndex points to the last URI", async () => {
    const result = await render(
      <PhotoLightbox
        uris={["https://example.com/img1.jpg", "https://example.com/img2.jpg"]}
        initialIndex={1}
        onClose={jest.fn()}
      />,
    );

    const prevBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Previous photo",
      { includeSelf: true },
    );
    expect(prevBtn).toHaveLength(1);

    // At last index there is no Next button.
    const nextBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Next photo",
      { includeSelf: true },
    );
    expect(nextBtn).toHaveLength(0);

    await result.unmount();
  });

  it("renders dot indicators equal to the number of URIs when more than one is supplied", async () => {
    const result = await render(
      <PhotoLightbox
        uris={["https://example.com/img1.jpg", "https://example.com/img2.jpg"]}
        initialIndex={0}
        onClose={jest.fn()}
      />,
    );

    // Each dot is an rn-view whose style prop is an array that includes
    // the `styles.dot` object (width: 7, height: 7, borderRadius: 3.5).
    // StyleSheet.create is mocked to return the object as-is so the full
    // style array is preserved on the node.
    const dotViews = result.root!.queryAll(
      (n) => {
        if ((n.type as string) !== "rn-view") return false;
        const style = n.props.style;
        if (!Array.isArray(style)) return false;
        return style.some(
          (s: unknown) =>
            s !== null &&
            typeof s === "object" &&
            (s as Record<string, unknown>).width === 7 &&
            (s as Record<string, unknown>).height === 7,
        );
      },
      { includeSelf: true },
    );

    // There are two URIs so two dots must be rendered.
    expect(dotViews).toHaveLength(2);

    await result.unmount();
  });

  it("renders no navigation buttons or dot indicators when only one URI is supplied", async () => {
    const result = await render(
      <PhotoLightbox
        uris={["https://example.com/img1.jpg"]}
        initialIndex={0}
        onClose={jest.fn()}
      />,
    );

    const nextBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Next photo",
      { includeSelf: true },
    );
    expect(nextBtn).toHaveLength(0);

    const prevBtn = result.root!.queryAll(
      (n) => (n.type as string) === "rn-pressable" &&
              n.props.accessibilityLabel === "Previous photo",
      { includeSelf: true },
    );
    expect(prevBtn).toHaveLength(0);

    const dotViews = result.root!.queryAll(
      (n) => {
        if ((n.type as string) !== "rn-view") return false;
        const style = n.props.style as Record<string, unknown> | undefined;
        if (!style) return false;
        const bg = style.backgroundColor as string | undefined;
        return bg === "#fff" || bg === "rgba(255,255,255,0.35)";
      },
      { includeSelf: true },
    );
    expect(dotViews).toHaveLength(0);

    await result.unmount();
  });

  it("renders no content (returns null) when uris is empty", async () => {
    const result = await render(
      <PhotoLightbox
        uris={[]}
        initialIndex={0}
        onClose={jest.fn()}
      />,
    );

    // Modal visible=false → mock returns null → root is undefined (container has no children).
    const root = result.root;
    const modal = root
      ? root.queryAll(
          (n) => (n.type as string) === "rn-modal",
          { includeSelf: true },
        )
      : [];
    expect(modal).toHaveLength(0);

    await result.unmount();
  });
});
