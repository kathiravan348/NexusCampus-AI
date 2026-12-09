import {
  AssetSchema,
  LessonPlanSchema,
  OutcomeFrameworkSchema,
  PositionSchema,
  ProgramSchema,
  ResearchProjectSchema,
  ResearchPublicationSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AccreditationEvidenceLink,
  type ModuleId,
  type Page,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  NO_PERSIST,
  useAssets,
  useLessonPlans,
  useOutcomeFrameworks,
  usePositions,
  usePrograms,
  useResearchProjects,
  useResearchPublications,
  useScopedQuery,
  type Parser,
} from "@nexus/services";
import { DataTablePagination, Select } from "@nexus/ui-core";
import { useLayoutEffect, useState, type ComponentType } from "react";
import { MODULES } from "../../app/modules";
import { useModuleAccess } from "../../app/RouteGuard";
import { TimeQueryState, type TimeQueryStateProps } from "../m49/StaffPicker";

type PickerProps = { readonly value: string; readonly onChange: (id: string) => void };
const pages = {
  programs: pageSchema(ProgramSchema),
  lessonPlans: pageSchema(LessonPlanSchema),
  outcomeFrameworks: pageSchema(OutcomeFrameworkSchema),
  positions: pageSchema(PositionSchema),
  assets: pageSchema(AssetSchema),
  projects: pageSchema(ResearchProjectSchema),
  publications: pageSchema(ResearchPublicationSchema),
};

function SourceRecords<T extends { readonly id: string }>({
  query,
  path,
  schema,
  label,
  value,
  onChange,
}: PickerProps & {
  readonly query: TimeQueryStateProps["query"] & { readonly data: Page<T> | undefined };
  readonly path: string;
  readonly schema: Parser<Page<T>>;
  readonly label: (row: T) => string;
}) {
  const t = useText();
  const [page, setPage] = useState(1);
  const pageSize = query.data?.pageSize ?? PAGE_SIZE_MAX;
  const nextPage = useScopedQuery(
    (scope) => [scope.tenantId, scope.userId, "m72", "source-options", path, page, pageSize],
    (client, signal) => client.get(path, schema, { page, pageSize }, { signal }),
    page > 1 && !!query.data && !query.isError,
    NO_PERSIST,
  );
  const selectedPage = page === 1 || query.isError || !query.data ? query : nextPage;
  const options = selectedPage.data?.items.map((row) => ({ value: row.id, label: label(row) }));
  const selectionAvailable =
    !selectedPage.isError && options?.some((option) => option.value === value);
  useLayoutEffect(() => {
    if (value && !selectionAvailable) onChange("");
  }, [onChange, selectionAvailable, value]);
  return (
    <div className="space-y-2">
      {selectedPage.isError || !options ? (
        <TimeQueryState query={selectedPage} />
      ) : options.length === 0 ? (
        <p>{t("m72.evidence.noRecords")}</p>
      ) : (
        <Select
          name="sourceId"
          label={t("m72.evidence.sourceRecord")}
          className="min-h-11"
          value={value}
          options={[{ value: "", label: t("m72.evidence.chooseRecord") }, ...options]}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {!query.isError && query.data && query.data.total > pageSize && (
        <div className="[&_button]:min-h-11 [&_button]:min-w-11">
          <DataTablePagination
            page={page}
            pageSize={pageSize}
            total={query.data.total}
            onPageChange={(next) => {
              onChange("");
              setPage(next);
            }}
          />
        </div>
      )}
    </div>
  );
}

function Programs(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={usePrograms()}
      path="/programs"
      schema={pages.programs}
      label={(row) => `${row.code} · ${row.name}`}
    />
  );
}

function LessonPlans(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={useLessonPlans()}
      path="/lesson-plans"
      schema={pages.lessonPlans}
      label={(row) => row.title}
    />
  );
}

function OutcomeFrameworks(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={useOutcomeFrameworks()}
      path="/outcome-frameworks"
      schema={pages.outcomeFrameworks}
      label={(row) => `${row.code} · ${row.name}`}
    />
  );
}

function Positions(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={usePositions()}
      path="/positions"
      schema={pages.positions}
      label={(row) => `${row.code} · ${row.title}`}
    />
  );
}

function Assets(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={useAssets()}
      path="/assets"
      schema={pages.assets}
      label={(row) => `${row.tag} · ${row.name}`}
    />
  );
}

function ResearchProjects(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={useResearchProjects()}
      path="/research-projects"
      schema={pages.projects}
      label={(row) => `${row.code} · ${row.title}`}
    />
  );
}

function ResearchPublications(props: PickerProps) {
  return (
    <SourceRecords
      {...props}
      query={useResearchPublications()}
      path="/research-publications"
      schema={pages.publications}
      label={(row) => row.title}
    />
  );
}

type EvidenceKind = {
  readonly module: ModuleId;
  readonly entity: string;
  readonly label: MessageKey;
  readonly Records: ComponentType<PickerProps>;
};

const evidenceKinds: readonly EvidenceKind[] = [
  { module: "M15", entity: "program", label: "m72.source.program", Records: Programs },
  { module: "M29", entity: "lesson_plan", label: "m72.source.lessonPlan", Records: LessonPlans },
  {
    module: "M29",
    entity: "outcome_framework",
    label: "m72.source.outcomeFramework",
    Records: OutcomeFrameworks,
  },
  { module: "M47", entity: "position", label: "m72.source.position", Records: Positions },
  { module: "M57", entity: "asset", label: "m72.source.asset", Records: Assets },
  {
    module: "M71",
    entity: "research_project",
    label: "m72.source.researchProject",
    Records: ResearchProjects,
  },
  {
    module: "M71",
    entity: "research_publication",
    label: "m72.source.researchPublication",
    Records: ResearchPublications,
  },
];

export function evidenceLabel({
  fileId,
  sourceModule,
  sourceRef,
}: AccreditationEvidenceLink): MessageKey {
  if (fileId) return "m72.evidence.file";
  return (
    evidenceKinds.find(
      ({ module, entity }) => module === sourceModule && entity === sourceRef?.entity,
    )?.label ?? "m72.evidence.record"
  );
}

export function useEvidenceKinds() {
  const access = useModuleAccess();
  return evidenceKinds.filter(({ module }) => {
    const entry = MODULES.find(({ moduleId }) => moduleId === module);
    return entry && entry.permission !== null && access.isVisible(entry);
  });
}

export function EvidenceSourcePicker({
  kinds,
  entity,
  onKindChange,
  value,
  onChange,
}: PickerProps & {
  readonly kinds: readonly EvidenceKind[];
  readonly entity: string;
  readonly onKindChange: (entity: string) => void;
}) {
  const t = useText();
  const Records = kinds.find((kind) => kind.entity === entity)?.Records;
  return (
    <div className="space-y-2">
      <Select
        label={t("m72.evidence.sourceKind")}
        className="min-h-11"
        value={entity}
        options={[
          { value: "", label: t("m72.evidence.chooseKind") },
          ...kinds.map((kind) => ({ value: kind.entity, label: t(kind.label) })),
        ]}
        onChange={(event) => onKindChange(event.target.value)}
      />
      {Records && <Records key={entity} value={value} onChange={onChange} />}
    </div>
  );
}
