import { CONTENT_ASSET_UPLOAD_MAX_BYTES, CONTENT_ASSET_UPLOAD_TYPES } from "@nexus/contracts";
import { TENANT } from "@nexus/mocks";
import { ApiRequestError } from "@nexus/services";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ContentAssetUploadForm } from "./ContentAssetUploadForm";

const upload = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  reset: vi.fn(),
  isPending: false,
}));

vi.mock("@nexus/services", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexus/services")>()),
  useUploadContentAsset: () => upload,
}));

async function renderForm() {
  signInAs(persona(TENANT.riverside, "teacher"));
  render(
    <AppProviders db={freshDb()}>
      <ContentAssetUploadForm />
    </AppProviders>,
  );
  return {
    form: await screen.findByRole("form", { name: "Upload a teaching file" }),
    kind: screen.getByRole("combobox", { name: "File kind" }),
    file: screen.getByLabelText(/Teaching file/),
    submit: screen.getByRole("button", { name: "Upload file" }),
  };
}

describe("ContentAssetUploadForm (M31)", () => {
  afterEach(() => {
    upload.mutateAsync.mockReset();
    upload.reset.mockClear();
    upload.isPending = false;
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("limits the picker to the selected kind and refuses a file of the wrong type", async () => {
    const { file, form, kind } = await renderForm();
    expect(file).toHaveAttribute("accept", CONTENT_ASSET_UPLOAD_TYPES.image.join(","));
    fireEvent.change(kind, { target: { value: "document" } });
    expect(file).toHaveAttribute("accept", "application/pdf");
    fireEvent.change(file, {
      target: { files: [new File(["clip"], "clip.mp4", { type: "video/mp4" })] },
    });
    fireEvent.submit(form);
    expect(screen.getByText("Choose a file format supported by the selected kind.")).toBeVisible();
    expect(upload.mutateAsync).not.toHaveBeenCalled();
  });

  it("refuses files above the size limit before invoking the hook", async () => {
    const { file, form } = await renderForm();
    const oversized = new File(["image"], "large.png", { type: "image/png" });
    vi.spyOn(oversized, "size", "get").mockReturnValue(CONTENT_ASSET_UPLOAD_MAX_BYTES + 1);
    fireEvent.change(file, { target: { files: [oversized] } });
    fireEvent.submit(form);
    expect(screen.getByText("Choose a file that is 2 GB or smaller.")).toBeVisible();
    expect(upload.mutateAsync).not.toHaveBeenCalled();
  });

  it("uploads the picked file by name and resets the form after success", async () => {
    upload.mutateAsync.mockResolvedValue(undefined);
    const { file, form, kind } = await renderForm();
    const picked = new File(["WEBVTT"], "lesson-en.vtt", { type: "text/vtt" });
    fireEvent.change(kind, { target: { value: "captions" } });
    fireEvent.change(file, { target: { files: [picked] } });
    fireEvent.submit(form);
    expect(upload.mutateAsync).toHaveBeenCalledExactlyOnceWith({
      file: picked,
      kind: "captions",
      fileName: "lesson-en.vtt",
    });
    expect(await screen.findByText("Teaching file uploaded.")).toHaveAttribute("role", "status");
    expect(kind).toHaveValue("image");
    expect(upload.reset).toHaveBeenCalledTimes(1);
  });

  it("disables the form and never submits while offline", async () => {
    const { file, form, kind, submit } = await renderForm();
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText("Uploading teaching files needs a connection.")).toBeVisible();
    expect(kind).toBeDisabled();
    expect(file).toBeDisabled();
    expect(submit).toBeDisabled();
    fireEvent.submit(form);
    expect(upload.mutateAsync).not.toHaveBeenCalled();
  });

  it("disables submit while the upload is pending", async () => {
    upload.isPending = true;
    const { form, submit } = await renderForm();
    expect(submit).toBeDisabled();
    fireEvent.submit(form);
    expect(upload.mutateAsync).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ApiRequestError(422, {
        code: "invalid_request",
        message: "Invalid upload",
        details: [{ path: "file", message: "Upload is missing" }],
      }),
      "The file changed or did not arrive. Try again.",
    ],
    [new Error("Invalid PNG signature"), "This image could not be prepared."],
  ])("shows the localized file error when the upload rejects with %s", async (error, message) => {
    upload.mutateAsync.mockRejectedValue(error);
    const { file, form } = await renderForm();
    fireEvent.change(file, {
      target: { files: [new File(["image"], "lesson.png", { type: "image/png" })] },
    });
    fireEvent.submit(form);
    expect(await screen.findByText(message)).toBeVisible();
    expect(upload.reset).toHaveBeenCalledTimes(1);
  });
});
