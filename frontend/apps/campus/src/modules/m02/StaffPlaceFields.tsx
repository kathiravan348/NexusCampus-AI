import { useText } from "@nexus/i18n";
import type { StaffProfileInput, TenantResponse } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";

/** The three fields as typed; `campusId: ""` = the whole institution. */
export interface StaffPlace {
  readonly institutionId: string;
  readonly campusId: string;
  readonly effectiveFrom: string;
}

/** Starts at the only institution there is, or at the place the role is given. */
export function startPlace(
  tenant: TenantResponse | undefined,
  effectiveFrom: string,
  targetId = "",
): StaffPlace {
  const campus = tenant?.campuses.find((c) => c.id === targetId);
  const only = tenant?.institutions.length === 1 ? tenant.institutions[0] : undefined;
  const institution = tenant?.institutions.find((i) => i.id === targetId) ?? only;
  return {
    institutionId: campus?.institutionId ?? institution?.id ?? "",
    campusId: campus?.id ?? "",
    effectiveFrom,
  };
}

export function isComplete(place: StaffPlace): boolean {
  return place.institutionId !== "" && place.effectiveFrom !== "";
}

export function staffProfileOf(place: StaffPlace): StaffProfileInput {
  return { ...place, campusId: place.campusId || null };
}

export interface StaffPlaceFieldsProps {
  readonly tenant: TenantResponse | undefined;
  readonly value: StaffPlace;
  readonly onChange: (value: StaffPlace) => void;
  /** Shows what is missing after a try to save. */
  readonly showErrors?: boolean;
}

/** Institution, campus and start date of a staff profile (M02). */
export function StaffPlaceFields({ tenant, value, onChange, showErrors }: StaffPlaceFieldsProps) {
  const t = useText();
  const missing = (v: string) => (showErrors && v === "" ? t("common.required") : undefined);
  const campuses = (tenant?.campuses ?? []).filter((c) => c.institutionId === value.institutionId);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Select
        label={t("m02.staff.institution")}
        required
        placeholder={t("m02.invite.pick")}
        options={(tenant?.institutions ?? []).map((i) => ({ value: i.id, label: i.name }))}
        value={value.institutionId}
        error={missing(value.institutionId)}
        onChange={(e) => onChange({ ...value, institutionId: e.target.value, campusId: "" })}
      />
      <Select
        label={t("m02.staff.campus")}
        disabled={value.institutionId === ""}
        options={[
          { value: "", label: t("m02.staff.allCampuses") },
          ...campuses.map((c) => ({ value: c.id, label: c.name })),
        ]}
        value={value.campusId}
        onChange={(e) => onChange({ ...value, campusId: e.target.value })}
      />
      <Input
        type="date"
        label={t("m02.staff.from")}
        required
        value={value.effectiveFrom}
        error={missing(value.effectiveFrom)}
        onChange={(e) => onChange({ ...value, effectiveFrom: e.target.value })}
      />
    </div>
  );
}
