import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Toast, ToastRegion } from "./Toast";

function renderToast(initial: string | null) {
  const [message, setMessage] = createSignal<string | null>(initial);
  const onDismiss = vi.fn(() => setMessage(null));
  render(() => (
    <>
      <ToastRegion />
      <Toast tone="error" message={message()} dismissLabel="Dismiss error" onDismiss={onDismiss} />
    </>
  ));
  return { setMessage, onDismiss };
}

describe("Toast", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows the message and reports a user dismissal", async () => {
    const { onDismiss } = renderToast("disk offline");
    expect(await screen.findByText("disk offline")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));

    await waitFor(() => expect(screen.queryByText("disk offline")).toBeNull());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("updates in place and closes when the message is cleared", async () => {
    const { setMessage, onDismiss } = renderToast("first");
    expect(await screen.findByText("first")).toBeTruthy();

    setMessage("second");
    expect(await screen.findByText("second")).toBeTruthy();
    expect(screen.getAllByRole("status")).toHaveLength(1);

    setMessage(null);
    await waitFor(() => expect(screen.queryByText("second")).toBeNull());
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
