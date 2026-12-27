import {
  CameraIncidentCheckSchema,
  CameraIncidentSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CameraIncidentCheckInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";

/** M92 from an incident to the recorder (NEX-870, D351): online only, nothing is kept on the device. */
const incidents = (s: KeyScope) => queryKeys.m92.incidents(s);

export const useCameraIncidents = () =>
  useScopedQuery(
    incidents,
    (c, signal) =>
      c.get(
        "/camera-incidents",
        pageSchema(CameraIncidentSchema),
        { pageSize: PAGE_SIZE_MAX },
        { signal },
      ),
    true,
    NO_PERSIST,
  );

export const useCheckCameraIncident = () =>
  useOnlineWrite(
    "POST",
    (body: CameraIncidentCheckInput) => ({ path: "/camera-incident-checks", body }),
    CameraIncidentCheckSchema,
    [incidents],
  );
