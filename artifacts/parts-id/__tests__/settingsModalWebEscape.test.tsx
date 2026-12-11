/**
 * Guards the installed React Native Web Modal behavior used by Search Settings:
 * Escape must flow through onRequestClose.
 *
 * @jest-environment jsdom
 */

import { fireEvent, render } from "@testing-library/react";
import React from "react";

const WebModal = jest.requireActual<{
  Modal: React.ComponentType<{
    visible: boolean;
    transparent?: boolean;
    onRequestClose?: () => void;
    children?: React.ReactNode;
  }>;
}>("react-native-web").Modal;

describe("React Native Web Modal Escape dismissal", () => {
  it("routes Escape to onRequestClose", () => {
    const onRequestClose = jest.fn();
    const { unmount } = render(
      <WebModal visible transparent onRequestClose={onRequestClose}>
        <div>Settings</div>
      </WebModal>,
    );

    fireEvent.keyUp(document, { key: "Escape" });

    expect(onRequestClose).toHaveBeenCalledTimes(1);
    unmount();
  });
});
