import {
  CameraPlacesSchema,
  CameraProblemSchema,
  CameraRecorderSchema,
  CameraSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CameraChangeInput,
  type CameraInput,
  type CameraRecorderChangeInput,
  type CameraRecorderInput,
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
    [recorders, problems],
  );

export const useAddCamera = () =>
  useOnlineWrite("POST", (body: CameraInput) => ({ path: "/cameras", body }), CameraSchema, [
    cameras,
  ]);

export const useChangeCamera = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<CameraChangeInput>) => ({
      path: `/cameras/${encodeURIComponent(id)}`,
      body: input,
    }),
    CameraSchema,
    [cameras, problems],
  );
