import { getDirection, useText } from "@nexus/i18n";
import { useMe, useRooms } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { BookingsTab } from "./BookingsTab";
import { PlansTab } from "./PlansTab";
import { TicketsTab } from "./TicketsTab";

export function FacilitiesPage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const rooms = useRooms();
  const [tab, setTab] = useState("bookings");

  if (!me.data || readFailed(me)) return <TimeQueryState query={me} />;

  const canManage = me.data.permissions.includes("m59.facility.manage");
  const canBook = canManage || me.data.permissions.includes("m59.booking.create");
  const canReadTickets = canManage || me.data.permissions.includes("m59.ticket.create");
  const roomItems = readFailed(rooms) ? [] : (rooms.data?.items ?? []);
  const roomNames = new Map(roomItems.map((room) => [room.id, room.name]));
  const tabs = [
    {
      value: "bookings",
      label: t("m59.tab.bookings"),
      content: (
        <BookingsTab
          rooms={roomItems}
          roomNames={roomNames}
          canBook={canBook}
          canManage={canManage}
          viewerPersonId={me.data.person.id}
        />
      ),
    },
    ...(canReadTickets
      ? [
          {
            value: "maintenance",
            label: t("m59.tab.maintenance"),
            content: <TicketsTab canManage={canManage} rooms={roomItems} roomNames={roomNames} />,
          },
        ]
      : []),
    ...(canManage
      ? [{ value: "plans", label: t("m59.tab.plans"), content: <PlansTab roomNames={roomNames} /> }]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-4 [&_button]:min-h-11 [&_button]:min-w-11">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m59.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m59.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m59.offline.note")}
        </p>
      )}
      <Tabs
        ariaLabel={t("m59.page.tabs")}
        dir={getDirection(locale)}
        value={tabs.some((item) => item.value === tab) ? tab : "bookings"}
        onValueChange={setTab}
        items={tabs}
      />
    </div>
  );
}

export default FacilitiesPage;
