import {
  CameraClassroomRuleSchema,
  CameraNoticeSchema,
  CameraPlacesSchema,
  CameraProblemSchema,
  CameraRecorderSchema,
  CameraSchema,
  CameraViewerChoicesSchema,
  CameraViewerEntrySchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CameraChangeInput,
  type CameraClassroomRuleInput,
  type CameraInput,
  type CameraRecorderChangeInput,
  type CameraRecorderInput,
  type CameraViewerInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";

/** M92 recorders and cameras (NEX-866, D347): online only, nothing is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const RecorderPage = pageSchema(CameraRecorderSchema);
const CameraPage = pageSchema(CameraSchema);
const ProblemPage = pageSchema(CameraProblemSchema);
interface Change<T> {
  readonly id: string;
  readonly input: T;
}
const recorders = (s: KeyScope) => queryKeys.m92.recorders(s);
const cameras = (s: KeyScope) => queryKeys.m92.cameras(s);
const problems = (s: KeyScope) => queryKeys.m92.problems(s);
const viewers = (s: KeyScope) => queryKeys.m92.viewers(s);
const choices = (s: KeyScope) => queryKeys.m92.viewerChoices(s);
const notice = (s: KeyScope) => queryKeys.m92.notice(s);

export const useCameraRecorders = () =>
  useScopedQuery(
    recorders,
    (c, signal) => c.get("/camera-recorders", RecorderPage, all, { signal }),
    true,
    NO_PERSIST,
  );

export const useCameras = () =>
  useScopedQuery(
    cameras,
    (c, signal) => c.get("/cameras", CameraPage, all, { signal }),
    true,
    NO_PERSIST,
  );

/** Problems now first, then the earlier ones. */
export const useCameraProblems = () =>
  useScopedQuery(
    problems,
    (c, signal) => c.get("/camera-problems", ProblemPage, all, { signal }),
    true,
    NO_PERSIST,
  );

/** Names of campuses, rooms and vehicles, and where a camera may be added. */
export const useCameraPlaces = () =>
  useScopedQuery(
    (s) => queryKeys.m92.places(s),
    (c, signal) => c.get("/camera-places", CameraPlacesSchema, undefined, { signal }),
    true,
    NO_PERSIST,
  );

export const useAddCameraRecorder = () =>
  useOnlineWrite(
    "POST",
    (body: CameraRecorderInput) => ({ path: "/camera-recorders", body }),
    CameraRecorderSchema,
    [recorders],
  );

export const useChangeCameraRecorder = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<CameraRecorderChangeInput>) => ({
      path: `/camera-recorders/${encodeURIComponent(id)}`,
      body: input,
    }),
    CameraRecorderSchema,
    [recorders, problems, notice],
  );

export const useAddCamera = () =>
  useOnlineWrite("POST", (body: CameraInput) => ({ path: "/cameras", body }), CameraSchema, [
    cameras,
    choices,
    notice,
  ]);

export const useChangeCamera = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<CameraChangeInput>) => ({
      path: `/cameras/${encodeURIComponent(id)}`,
      body: input,
    }),
    CameraSchema,
    [cameras, problems, choices, notice],
  );

/** Who may watch (NEX-868, D349): choices in force first, then the ended ones. */
export const useCameraViewers = () =>
  useScopedQuery(
    viewers,
    (c, signal) => c.get("/camera-viewers", pageSchema(CameraViewerEntrySchema), all, { signal }),
    true,
    NO_PERSIST,
  );

/** People, cameras and the state of the classroom lock. */
export const useCameraViewerChoices = () =>
  useScopedQuery(
    choices,
    (c, signal) =>
      c.get("/camera-viewer-choices", CameraViewerChoicesSchema, undefined, { signal }),
    true,
    NO_PERSIST,
  );

export const useChooseCameraViewer = () =>
  useOnlineWrite(
    "POST",
    (body: CameraViewerInput) => ({ path: "/camera-viewers", body }),
    CameraViewerEntrySchema,
    [viewers],
  );

export const useEndCameraViewer = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: `/camera-viewers/${encodeURIComponent(id)}/end`, body: {} }),
    CameraViewerEntrySchema,
    [viewers],
  );

export const useOpenClassrooms = () =>
  useOnlineWrite(
    "POST",
    (body: CameraClassroomRuleInput) => ({ path: "/camera-classroom-rules", body }),
    CameraClassroomRuleSchema,
    [choices],
  );

/** Locks classrooms again and ends every choice with a classroom camera. */
export const useLockClassrooms = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: `/camera-classroom-rules/${encodeURIComponent(id)}/end`, body: {} }),
    CameraClassroomRuleSchema,
    [choices, viewers],
  );

/** For everybody at the school: in which kinds of places cameras are in use. */
export const useCameraNotice = (enabled: boolean) =>
  useScopedQuery(
    notice,
    (c, signal) => c.get("/camera-notice", CameraNoticeSchema, undefined, { signal }),
    enabled,
    NO_PERSIST,
  );
