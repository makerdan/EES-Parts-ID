// Compile-only contract. Real installed declarations, never ambient replacements.
import { BlurView, type BlurViewProps } from "expo-blur";
import { CameraView } from "expo-camera";
import type { File } from "expo-file-system";
import type { ComponentRef } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Circle, Svg } from "react-native-svg";

function upstreamApiContract(
  camera: ComponentRef<typeof CameraView>,
  scroll: ComponentRef<typeof ScrollView>,
  view: ComponentRef<typeof View>,
  file: File,
) {
  scroll.scrollTo({ y: 0 });
  view.measure(() => {});
  const photo: ReturnType<typeof camera.takePictureAsync> = camera.takePictureAsync();
  const write: Promise<void> = file.write("sdk58");
  // @ts-expect-error The upstream prop accepts only supported native blur methods.
  const obsoleteBlur: BlurViewProps = { blurMethod: "not-an-sdk-method" };
  // @ts-expect-error RN 0.88 removed absoluteFillObject from its strict API.
  const obsoleteFill = StyleSheet.absoluteFillObject;
  return {
    photo, write, obsoleteBlur, obsoleteFill,
    element: <GestureHandlerRootView><BlurView blurMethod="none" /><CameraView /><Svg><Circle r={1} /></Svg></GestureHandlerRootView>,
  };
}

// Keep this a compile-only function, not an application startup dependency.
void upstreamApiContract;
