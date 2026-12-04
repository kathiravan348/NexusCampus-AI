import { MEDIA_UPLOAD_MAX_BYTES, MEDIA_UPLOAD_TYPES } from "@nexus/contracts";
import { TENANT } from "@nexus/mocks";
import { ApiRequestError, createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { MediaUploadForm } from "./MediaUploadForm";

const upload = vi.hoisted(() => ({
  mutate: vi.fn<(input: unknown) => Promise<unknown>>(),
  useRealUpload: false,
}));

vi.mock("@nexus/services", async (importOriginal) => {
  const services = await importOriginal<typeof import("@nexus/services")>();
  return {
    ...services,
    useUploadMediaItem() {
      const mutation = services.useUploadMediaItem();
      return {
        ...mutation,
        mutateAsync: (input: Parameters<typeof mutation.mutateAsync>[0]) =>
          upload.useRealUpload ? mutation.mutateAsync(input) : upload.mutate(input),
      };
    },
  };
});

async function renderForm() {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MediaUploadForm />
    </AppProviders>,
  );
  return screen.findByRole("form", { name: "Upload media" });
}

const pickFile = (file: File) =>
  fireEvent.change(screen.getByLabelText(/^File/), { target: { files: [file] } });

const submit = () => fireEvent.click(screen.getByRole("button", { name: "Upload" }));

const pdf = () => new File(["sample"], "portfolio.pdf", { type: "application/pdf" });

describe("MediaUploadForm", () => {
  beforeEach(() => {
    upload.mutate.mockReset().mockResolvedValue(undefined);
    upload.useRealUpload = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts the contract MIME types and starts with the current local time", async () => {
    await renderForm();
    expect(screen.getByLabelText(/^File/)).toHaveAttribute(
      "accept",
      Object.values(MEDIA_UPLOAD_TYPES).flat().join(","),
    );
    const input = screen.getByLabelText<HTMLInputElement>(/^Taken at/);
    expect(Math.abs(Date.parse(input.value) - Date.now())).toBeLessThan(60_000);
    expect(screen.getByLabelText("Caption")).toHaveAttribute("maxlength", "500");
  });

  it.each([
    [
      () => new File(["sample"], "notes.txt", { type: "text/plain" }),
      "Choose a supported photo, video, audio file or PDF.",
    ],
    [
      () => Object.defineProperty(pdf(), "size", { value: MEDIA_UPLOAD_MAX_BYTES + 1 }),
      "Choose a file that is 200 MB or smaller.",
    ],
  ])("refuses an invalid file before upload", async (file, message) => {
    await renderForm();
    pickFile(file());
    expect(screen.getByText(message)).toBeVisible();
    submit();
    expect(screen.getByText(message)).toBeVisible();
    expect(upload.mutate).not.toHaveBeenCalled();
  });

  it("uploads a staff-only file without tags and resets the form on success", async () => {
    await renderForm();
    const file = pdf();
    const date = "2026-12-04T09:30";
    const clearFile = vi.spyOn(screen.getByLabelText<HTMLInputElement>(/^File/), "value", "set");
    pickFile(file);
    fireEvent.change(screen.getByLabelText(/^Taken at/), { target: { value: date } });
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "A sample portfolio" } });
    submit();
    expect(upload.mutate).toHaveBeenCalledExactlyOnceWith({
      file,
      kind: "document",
      fileName: file.name,
      capturedAt: new Date(date).toISOString(),
      visibility: "staff_only",
      caption: "A sample portfolio",
      taggedLearnerIds: [],
      outcomeIds: [],
    });
    expect(await screen.findByText("Media uploaded.")).toHaveAttribute("role", "status");
    expect(clearFile).toHaveBeenCalledWith("");
    expect(screen.getByLabelText("Caption")).toHaveValue("");
  });

  it("requires a learner for family visibility and submits selected learner IDs", async () => {
    await renderForm();
    const tags = screen.getByRole<HTMLSelectElement>("listbox", { name: /^Tagged learners/ });
    const learners = await within(tags).findAllByRole<HTMLOptionElement>("option");
    pickFile(pdf());
    fireEvent.change(screen.getByLabelText("Who can see this"), {
      target: { value: "tagged_families" },
    });
    submit();
    expect(screen.getByText("Tag at least one learner to share with families.")).toBeVisible();
    expect(upload.mutate).not.toHaveBeenCalled();
    const selected = learners.slice(0, 2);
    selected.forEach((option) => {
      option.selected = true;
    });
    fireEvent.change(tags);
    submit();
    expect(upload.mutate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        taggedLearnerIds: selected.map((learner) => learner.value),
        visibility: "tagged_families",
      }),
    );
    await waitFor(() => expect(tags.selectedOptions).toHaveLength(0));
    expect(screen.getByLabelText("Who can see this")).toHaveValue("staff_only");
  });

  it("disables the form while offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const form = await renderForm();
    expect(screen.getByText("Uploading media needs a connection.")).toBeVisible();
    expect(screen.getByLabelText(/^File/)).toBeDisabled();
    expect(screen.getByLabelText(/^Taken at/)).toBeDisabled();
    expect(screen.getByLabelText("Caption")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    fireEvent.submit(form);
    expect(upload.mutate).not.toHaveBeenCalled();
  });

  it("shows the retry message when the completed file is rejected", async () => {
    upload.mutate.mockRejectedValueOnce(
      new ApiRequestError(422, {
        code: "invalid_request",
        message: "Upload did not match",
        details: [{ path: "file", message: "Mismatch" }],
      }),
    );
    await renderForm();
    pickFile(pdf());
    submit();
    expect(await screen.findByText("The file changed or did not arrive. Try again.")).toBeVisible();
  });

  it("uses the shared error for other upload failures", async () => {
    upload.mutate.mockRejectedValueOnce(new TypeError("Fetch failed"));
    await renderForm();
    pickFile(new File(["photo bytes"], "photo.jpg", { type: "image/jpeg" }));
    submit();
    expect(await screen.findByText("Something went wrong")).toBeVisible();
  });

  it.each(["image/jpeg", "image/png", "image/webp"])(
    "shows a preparation error for a malformed %s photo",
    async (type) => {
      upload.useRealUpload = true;
      await renderForm();
      pickFile(new File(["not a photo"], "malformed", { type }));
      submit();
      expect(await screen.findByText("This photo could not be prepared.")).toBeVisible();
    },
  );

  it("stays busy while the real mutation is pending", async () => {
    upload.useRealUpload = true;
    await renderForm();
    const file = new File(["photo"], "photo.jpg", { type: "image/jpeg" });
    let release = () => {};
    const bytes = new Promise<ArrayBuffer>((resolve) => {
      release = () => resolve(new ArrayBuffer(4));
    });
    Object.defineProperty(file, "arrayBuffer", { value: () => bytes });
    pickFile(file);
    submit();
    await waitFor(() => expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled());
    await act(async () => release());
    await waitFor(() => expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled());
  });
});
