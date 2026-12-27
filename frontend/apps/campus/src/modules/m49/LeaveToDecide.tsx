import { useText, type MessageKey } from "@nexus/i18n";
import { useLeaveToDecide } from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { readFailed } from "../m35/MasteryList";
import { LeaveRequestCard } from "./LeaveRequestCard";
import { TimeQueryState, useM49StaffName } from "./StaffPicker";

/** For approvers: the leave of all staff that waits for a decision, the one that begins next on top. */
export function LeaveToDecide({
  ownStaffProfileId,
  onNotice,
}: {
  readonly ownStaffProfileId: string | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const staffName = useM49StaffName();
  const paging = usePageState();
  const { page, pageSize } = paging;
  const waiting = useLeaveToDecide({ page, pageSize });
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section className="space-y-3" aria-labelledby="m49-to-decide-title">
      <h2 id="m49-to-decide-title" className="text-section-title font-semibold text-text-primary">
        {t("m49.toDecide.title")}
      </h2>
      {!waiting.data || readFailed(waiting) ? (
        <TimeQueryState query={waiting} />
      ) : waiting.data.items.length === 0 ? (
        <EmptyState title={t("m49.toDecide.empty")} />
      ) : (
        <ul aria-label={t("m49.toDecide.title")} className="space-y-3">
          {waiting.data.items.map((request, index) => (
            <LeaveRequestCard
              key={request.id}
              request={request}
              person={staffName(request.staffProfileId, (page - 1) * pageSize + index)}
              isOpen={openId === request.id}
              onToggle={() => setOpenId(openId === request.id ? null : request.id)}
              ownStaffProfileId={ownStaffProfileId}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={waiting.data} loading={waiting.isFetching} />
    </section>
  );
}
