/**
 * Web-render-path regression for MapPin3D and MapPinEmoji.
 *
 * Both components call useAnimatedProps() with a worklet returning an SVG
 * transform string on AnimatedG.  On web, a missing or misconfigured
 * react-native-worklets Babel plugin causes useAnimatedProps to throw
 * mid-hook-call, corrupting React's hook counter and triggering "Invalid hook
 * call" — exactly the symptom observed in the original bug.
 *
 * This file targets three failure modes:
 *
 *   1. Babel transform guard — compiles a real worklet through the installed
 *      preset, with a disabled-transform negative control. SDK 58 owns this
 *      transform; literal plugin presence is no longer the correct contract.
 *
 *   2. Callback invocation — the useAnimatedProps mock actually calls its
 *      argument so any runtime error in the worklet callback body (bad closure,
 *      wrong variable name, etc.) fails here rather than silently passing.
 *
 *   3. Animated-props data flow — asserts the svg-g (AnimatedG) element
 *      received animatedProps.transform with the expected SVG transform pattern,
 *      proving the complete hook→prop→render path was exercised.
 *
 * Platform.OS is set to "web" throughout to match the browser render path.
 */

// Required for act() in the node test environment.
// @ts-ignore
global.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { render, act } from "@testing-library/react-native";
import * as path from "path";
import { spawnSync } from "node:child_process";

// ─── react-native-svg ─────────────────────────────────────────────────────────

jest.mock("react-native-svg", () => require("./helpers/mapMocks").createSvgMock());

// ─── react-native  (Platform.OS = "web") ──────────────────────────────────────

jest.mock("react-native", () =>
  require("./helpers/mapMocks").createReactNativeMock({
    Platform: {
      OS: "web",
      select: (o: Record<string, unknown>) => o.web ?? o.default,
    },
    PixelRatio: { get: () => 3 },
  }),
);

// ─── @expo/vector-icons ──────────────────────────────────────────────────────

jest.mock("@expo/vector-icons", () => require("./helpers/mapMocks").createVectorIconsMock());

// ─── expo-asset ─────────────────────────────────────────────────────────────

jest.mock("expo-asset", () => require("./helpers/mapMocks").createExpoAssetMock());
// ─── @react-native-async-storage/async-storage ───────────────────────────────

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem:    jest.fn().mockResolvedValue(null),
  setItem:    jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

// ─── react-native-reanimated ──────────────────────────────────────────────────

jest.mock("react-native-reanimated", () => require("./helpers/mapMocks").createReanimatedMockWithPropsCallback());

// ─── react-native-gesture-handler ────────────────────────────────────────────
// Handled automatically by moduleNameMapper in jest.config.js → __mocks__/react-native-gesture-handler.js

// ─── @/utils/floorPlanCache ─────────────────────────────────────────────────

jest.mock("@/utils/floorPlanCache", () => require("./helpers/mapMocks").createFloorPlanCacheMock());

// ─── @/utils/mapViewport ─────────────────────────────────────────────────────

jest.mock("@/utils/mapViewport", () => require("./helpers/mapMocks").createMapViewportMock());

// ─── @/hooks/useColors ───────────────────────────────────────────────────────

jest.mock("@/hooks/useColors", () => require("./helpers/mapMocks").createUseColorsMock());

// ─── Runtime imports from react-native-reanimated ────────────────────────────
//
// These are intentionally NOT "import type" so the module is resolved and
// executed at test startup.  If the mock is accidentally stripped these
// assignments resolve to undefined and the canary tests below fail before any
// JSX is rendered.

import {
  useAnimatedProps,
  useSharedValue,
} from "react-native-reanimated";

import { MapPin3D, MapPinEmoji } from "@/components/WarehouseMapView";

// =============================================================================
// Babel config guard — the installed preset must actually transform worklets
//
// On web, a missing worklets Babel plugin causes useAnimatedProps to throw
// mid-hook-call (React "Invalid hook call"). Test real output, not a config token.
// =============================================================================

describe("babel.config.js — worklets plugin is configured", () => {
  it("transforms worklets on native and web, and detects a disabled transform", () => {
    // Run outside Jest's RN/Reanimated mocks, against the installed Babel APIs.
    const result = spawnSync(process.execPath, ["-e", `
      const babel = require("@babel/core");
      const config = require("./babel.config.js")({ cache() {} });
      const source = 'const opacity = 0.5; function updater() { "worklet"; return { opacity }; }';
      const fs = require("node:fs"), path = require("node:path");
      const directory = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sdk58-worklet-"));
      const filename = path.join(directory, "probe.js");
      fs.writeFileSync(filename, source);
      function transformed(platform, config) {
        const output = babel.transformSync(source, {
          ...config, configFile: false, babelrc: false,
          filename,
          caller: { name: "metro", platform, isDev: false, supportsStaticESM: true },
        }).code;
        // A worklet without captures can omit __closure. This probe explicitly
        // captures opacity and checks emitted worklet and capture metadata.
        return output.includes("__workletHash") &&
          output.includes("__pluginVersion") && output.includes("__closure");
      }
      const disabled = { ...config, plugins: [], presets: [
        [config.presets[0][0], { ...config.presets[0][1], worklets: false, reanimated: false }],
      ] };
      try {
        console.log(JSON.stringify({
          ios: transformed("ios", config), web: transformed("web", config),
          disabled: transformed("web", disabled),
        }));
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    `], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf8", timeout: 15_000,
    });
    expect(result.error).toBeUndefined();
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
    expect(JSON.parse(result.stdout)).toEqual({ ios: true, web: true, disabled: false });
  }, 20_000);

  it("babel.config.js can be required without throwing", () => {
    const configPath = path.resolve(__dirname, "../babel.config.js");
    expect(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const factory = require(configPath);
      factory({ cache: () => {} });
    }).not.toThrow();
  });
});

// =============================================================================
// Canary — react-native-reanimated exports are callable functions
//
// A future removal of the mock (or a reanimated upgrade that renames these
// exports) must fail here before any component is mounted.
// =============================================================================

describe("react-native-reanimated web mock — exports are callable functions", () => {
  it("useAnimatedProps is a function", () => {
    expect(typeof useAnimatedProps).toBe("function");
  });

  it("useSharedValue is a function", () => {
    expect(typeof useSharedValue).toBe("function");
  });

  it("useAnimatedProps() invokes the callback and returns its result", () => {
    const result = useAnimatedProps(() => ({ transform: "translate(0 0) scale(1) translate(0 0)" }));
    expect(result).toMatchObject({ transform: expect.stringContaining("translate") });
  });

  it("useSharedValue(1) returns a shared-value object", () => {
    const sv = useSharedValue(1);
    expect(sv).toBeDefined();
    expect(typeof sv).toBe("object");
  });
});

// =============================================================================
// MapPin3D — web platform render path
//
// Tests verify:
//   (a) Component mounts without throwing on Platform.OS = "web".
//   (b) The AnimatedG (svg-g) element receives animatedProps.transform —
//       proving the worklet callback was called and its return value flowed
//       through to the rendered element.  This is the data path that breaks
//       on web when the worklets Babel plugin is absent.
//   (c) Both steady-state (isNew=false) and entrance-animation (isNew=true)
//       branches are exercised, covering the withSpring / useEffect path.
// =============================================================================

describe("MapPin3D — mounts on web Platform.OS without throwing", () => {
  it("steady state (isNew=false): mounts and renders svg-path elements", async () => {
    const tree = await render(
      <MapPin3D cx={100} cy={200} size={20} fill="#f59e0b" stroke="#b45309" isNew={false} />,
    );

    const paths = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-path",
      { includeSelf: true },
    );
    expect(paths.length).toBeGreaterThan(0);

    await tree.unmount();
  });

  it("entrance animation (isNew=true): mounts without throwing (exercises withSpring on web)", async () => {
    const tree = await render(
      <MapPin3D cx={50} cy={80} size={15} fill="#8b5cf6" stroke="#6d28d9" isNew={true} />,
    );

    const paths = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-path",
      { includeSelf: true },
    );
    expect(paths.length).toBeGreaterThan(0);

    await tree.unmount();
  });

  it("AnimatedG (svg-g) receives animatedProps.transform — worklet callback was invoked", async () => {
    // With the mock calling the worklet callback, AnimatedG receives the
    // computed transform object as animatedProps.  If the callback threw (as
    // the real web Reanimated would if the Babel plugin were absent) or was
    // never called, animatedProps would be {} / undefined and this assertion
    // would fail.
    const tree = await render(
      <MapPin3D cx={100} cy={200} size={20} fill="#f59e0b" stroke="#b45309" />,
    );

    const groups = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-g",
      { includeSelf: true },
    );
    expect(groups.length).toBeGreaterThan(0);

    const animatedG = groups[0];
    // animatedProps is the prop passed to <AnimatedG animatedProps={...} />.
    // It should contain a transform string produced by the worklet callback.
    const ap = animatedG!.props.animatedProps as Record<string, unknown> | undefined;
    expect(ap).toBeDefined();
    expect(typeof ap?.transform).toBe("string");
    expect(ap?.transform as string).toMatch(/translate/);

    await tree.unmount();
  });

  it("animatedProps.transform encodes cx/cy — correct coordinate values were captured in closure", async () => {
    // The worklet callback closes over cx and cy.  Asserting their exact
    // values appear in the transform string verifies the closure was not
    // corrupted (another symptom of a bad worklet transform).
    const tree = await render(
      <MapPin3D cx={123} cy={456} size={20} fill="#f59e0b" stroke="#b45309" />,
    );

    const groups = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-g",
      { includeSelf: true },
    );
    const ap = groups[0]?.props.animatedProps as Record<string, unknown> | undefined;
    expect(ap?.transform).toMatch("123");
    expect(ap?.transform).toMatch("456");

    await tree.unmount();
  });
});

// =============================================================================
// MapPinEmoji — web platform render path
// =============================================================================

describe("MapPinEmoji — mounts on web Platform.OS without throwing", () => {
  it("steady state (isNew=false): mounts and renders Text emoji element", async () => {
    const tree = await render(
      <MapPinEmoji cx={100} cy={200} size={20} fill="#f59e0b" isNew={false} />,
    );

    const texts = tree.root!.queryAll(
      (n) => (n.type as string) === "Text",
      { includeSelf: true },
    );
    expect(texts.length).toBeGreaterThan(0);

    await tree.unmount();
  });

  it("entrance animation (isNew=true): mounts without throwing (exercises withSpring on web)", async () => {
    const tree = await render(
      <MapPinEmoji cx={50} cy={80} size={15} fill="#8b5cf6" isNew={true} />,
    );

    const texts = tree.root!.queryAll(
      (n) => (n.type as string) === "Text",
      { includeSelf: true },
    );
    expect(texts.length).toBeGreaterThan(0);

    await tree.unmount();
  });

  it("AnimatedG (svg-g) receives animatedProps.transform — worklet callback was invoked", async () => {
    const tree = await render(
      <MapPinEmoji cx={100} cy={200} size={20} fill="#f59e0b" />,
    );

    const groups = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-g",
      { includeSelf: true },
    );
    expect(groups.length).toBeGreaterThan(0);

    const ap = groups[0]?.props.animatedProps as Record<string, unknown> | undefined;
    expect(ap).toBeDefined();
    expect(typeof ap?.transform).toBe("string");
    expect(ap?.transform as string).toMatch(/translate/);

    await tree.unmount();
  });

  it("animatedProps.transform encodes cx/cy — correct coordinate values were captured in closure", async () => {
    const tree = await render(
      <MapPinEmoji cx={77} cy={88} size={15} fill="#8b5cf6" />,
    );

    const groups = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-g",
      { includeSelf: true },
    );
    const ap = groups[0]?.props.animatedProps as Record<string, unknown> | undefined;
    expect(ap?.transform).toMatch("77");
    expect(ap?.transform).toMatch("88");

    await tree.unmount();
  });

  it("colour-badge ellipse carries the expected fill colour on web", async () => {
    const tree = await render(
      <MapPinEmoji cx={100} cy={200} size={20} fill="#f59e0b" />,
    );

    const ellipses = tree.root!.queryAll(
      (n) => (n.type as string) === "svg-ellipse",
      { includeSelf: true },
    );
    const amberBadge = ellipses.find((n) => n.props.fill === "#f59e0b");
    expect(amberBadge).toBeDefined();

    await tree.unmount();
  });
});
