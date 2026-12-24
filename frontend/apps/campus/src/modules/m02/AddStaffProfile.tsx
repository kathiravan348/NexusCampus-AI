import { useText } from "@nexus/i18n";
import { ApiRequestError, useAddStaffProfile, useTenant } from "@nexus/services";
import { Banner, Button, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "./accessShared";
import {
  isComplete,
  StaffPlaceFields,
  staffProfileOf,
  startPlace,
  type StaffPlace,
} from "./StaffPlaceFields";

export interface AddStaffProfileProps {
  readonly userId: string;
  readonly online: boolean;
}

/** For a staff account without a staff profile: it can sign in but not record anything yet (M02). */
export function AddStaffProfile({ userId, online }: AddStaffProfileProps) {
  const t = useText();
  const toast = useToast();
  const tenant = useTenant();
  const { timeZone } = useRuntime();
  const add = useAddStaffProfile();
  const [edited, setEdited] = useState<StaffPlace | null>(null);
  const [tried, setTried] = useState(false);
  const place = edited ?? startPlace(tenant.data, todayIn(timeZone));

  const onAdd = async () => {
    setTried(true);
    if (!isComplete(place)) return;
    try {
      await add.mutateAsync({ userId, data: staffProfileOf(place) });
      toast.show({ tone: "success", title: t("m02.staff.added") });
    } catch (error) {
      const refused = error instanceof ApiRequestError && error.error.code === "not_found";
      toast.show({
        tone: "danger",
        title: t(refused ? "m02.staff.placeRefused" : "m02.access.saveFailed"),
      });
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="user-staff-profile">
      <h3 id="user-staff-profile" className="text-card-title font-semibold text-text-primary">
        {t("m02.staff.title")}
      </h3>
      <Banner tone="warning">{t("m02.staff.missing")}</Banner>
      <StaffPlaceFields
        tenant={tenant.data}
        value={place}
        onChange={setEdited}
        showErrors={tried}
      />
      <Button disabled={!online} loading={add.isPending} onClick={() => void onAdd()}>
        {t("m02.staff.add")}
      </Button>
    </section>
  );
}
