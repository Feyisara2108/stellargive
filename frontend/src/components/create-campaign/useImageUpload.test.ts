import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { useImageUpload } from "./useImageUpload";
import { DEFAULT_VALUES, type FormValues } from "./schema";

/**
 * #1507 — useImageUpload's failure modes. The create-campaign flow test only
 * covers a successful upload and an HTTP 500; this covers the "Unexpected
 * upload response" (invalid JSON), the network-error path, progress
 * rounding/capping, clearing the selection with `null`, and `reset()`.
 */

class FakeXMLHttpRequest {
  static instances: FakeXMLHttpRequest[] = [];

  status = 0;
  responseText = "";
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open = vi.fn();
  send = vi.fn();

  constructor() {
    FakeXMLHttpRequest.instances.push(this);
  }
}

function lastXhr(): FakeXMLHttpRequest {
  const xhr = FakeXMLHttpRequest.instances.at(-1);
  if (!xhr) throw new Error("No XMLHttpRequest was constructed");
  return xhr;
}

function useTestHarness() {
  const form = useForm<FormValues>({ defaultValues: DEFAULT_VALUES });
  const imageUpload = useImageUpload(form);
  return { form, imageUpload };
}

const pngFile = () => new File(["x"], "cover.png", { type: "image/png" });

afterEach(() => {
  vi.unstubAllGlobals();
  FakeXMLHttpRequest.instances = [];
});

describe("useImageUpload failure modes", () => {
  it('invalid JSON with a 200 status sets "Unexpected upload response." and clears metadataUri', async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);
    const { result } = renderHook(() => useTestHarness());

    let selectPromise!: Promise<void>;
    act(() => {
      selectPromise = result.current.imageUpload.onImageSelected(pngFile());
    });
    act(() => {
      const xhr = lastXhr();
      xhr.status = 200;
      xhr.responseText = "not valid json {";
      xhr.onload?.();
    });
    await act(async () => {
      await selectPromise;
    });

    expect(result.current.imageUpload.uploadError).toBe("Unexpected upload response.");
    expect(result.current.form.getValues("metadataUri")).toBe("");
    expect(result.current.imageUpload.isUploadingImage).toBe(false);
  });

  it('onerror sets "Network error while uploading image." and resets progress and isUploadingImage', async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);
    const { result } = renderHook(() => useTestHarness());

    let selectPromise!: Promise<void>;
    act(() => {
      selectPromise = result.current.imageUpload.onImageSelected(pngFile());
    });
    act(() => {
      const xhr = lastXhr();
      xhr.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 } as ProgressEvent);
    });
    expect(result.current.imageUpload.uploadProgress).toBe(40);

    act(() => {
      lastXhr().onerror?.();
    });
    await act(async () => {
      await selectPromise;
    });

    expect(result.current.imageUpload.uploadError).toBe("Network error while uploading image.");
    expect(result.current.imageUpload.uploadProgress).toBe(0);
    expect(result.current.imageUpload.isUploadingImage).toBe(false);
  });

  it("progress events update uploadProgress as a rounded percentage capped at 100", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);
    const { result } = renderHook(() => useTestHarness());

    let selectPromise!: Promise<void>;
    act(() => {
      selectPromise = result.current.imageUpload.onImageSelected(pngFile());
    });

    act(() => {
      lastXhr().upload.onprogress?.({
        lengthComputable: true,
        loaded: 1,
        total: 3,
      } as ProgressEvent);
    });
    expect(result.current.imageUpload.uploadProgress).toBe(33); // rounded, not floored/ceiled

    act(() => {
      // A buggy total smaller than loaded would overshoot 100% without the cap.
      lastXhr().upload.onprogress?.({
        lengthComputable: true,
        loaded: 150,
        total: 100,
      } as ProgressEvent);
    });
    expect(result.current.imageUpload.uploadProgress).toBe(100);

    act(() => {
      // Not lengthComputable: ignored, progress stays at its last value.
      lastXhr().upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 1 } as ProgressEvent);
    });
    expect(result.current.imageUpload.uploadProgress).toBe(100);

    act(() => {
      const xhr = lastXhr();
      xhr.status = 200;
      xhr.responseText = JSON.stringify({ metadata_uri: "ipfs://done" });
      xhr.onload?.();
    });
    await act(async () => {
      await selectPromise;
    });
  });

  it("onImageSelected(null) clears the file name and metadataUri", () => {
    const { result } = renderHook(() => useTestHarness());

    act(() => {
      result.current.form.setValue("metadataUri", "ipfs://existing");
    });

    act(() => {
      void result.current.imageUpload.onImageSelected(null);
    });

    expect(result.current.imageUpload.selectedFileName).toBe("");
    expect(result.current.form.getValues("metadataUri")).toBe("");
  });

  it("reset() clears all state", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);
    const { result } = renderHook(() => useTestHarness());

    let selectPromise!: Promise<void>;
    act(() => {
      selectPromise = result.current.imageUpload.onImageSelected(pngFile());
    });
    act(() => {
      lastXhr().onerror?.();
    });
    await act(async () => {
      await selectPromise;
    });
    expect(result.current.imageUpload.uploadError).not.toBe("");

    act(() => {
      result.current.imageUpload.reset();
    });

    expect(result.current.imageUpload.selectedFileName).toBe("");
    expect(result.current.imageUpload.uploadError).toBe("");
    expect(result.current.imageUpload.uploadProgress).toBe(0);
    expect(result.current.imageUpload.isUploadingImage).toBe(false);
  });
});
