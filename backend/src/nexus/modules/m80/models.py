"""M80 mappings (revision 0150, D216 rule 9, D246, D277, D302). No column holds a position, a picture or a template."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

DEVICE_KINDS = ("access_reader", "environment_sensor", "occupancy_counter", "energy_meter")
DEVICE_STATES = ("pending", "active", "faulty", "retired")
METRICS = ("temperature_c", "humidity_percent", "co2_ppm", "occupancy_count", "energy_kwh", "water_litres")
UNITS = {"electricity": "kwh", "water": "litres", "gas": "m3", "solar": "kwh"}
_at = sa.DateTime(timezone=True)


def _of_device(**more: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["device_id", "tenant_id"], ["iot_devices.id", "iot_devices.tenant_id"], **more)  # type: ignore[arg-type]


class IotDevice(Row, Base):
    __tablename__ = "iot_devices"
    __table_args__ = (
        _ref("edge_node_id", "edge_nodes"),
        _ref("facility_id", "rooms"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_iot_devices_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "external_id", name="uq_iot_devices_external"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint(_label("external_id", 120), name="external_id"),
        sa.CheckConstraint("provider_key ~ '^[a-z][a-z0-9_-]{1,31}$'", name="provider_key"),
        sa.CheckConstraint(_one_of("kind", DEVICE_KINDS), name="kind"),
        sa.CheckConstraint(_one_of("status", DEVICE_STATES), name="status"),
        sa.CheckConstraint("kind <> 'access_reader' OR edge_node_id IS NOT NULL", name="reader_server"),
        sa.CheckConstraint("(installed_at IS NULL) = (status = 'pending')", name="installed_at"),
        sa.CheckConstraint("(retired_at IS NULL) = (status <> 'retired')", name="retired_at"),
        sa.CheckConstraint("retired_at >= installed_at", name="retired_after_installed"),
        sa.Index("ix_iot_devices_tenant", "tenant_id", "created_at"),
    )

    name: Mapped[str] = mapped_column(sa.Text())
    kind: Mapped[str] = mapped_column(sa.String(24))
    provider_key: Mapped[str] = mapped_column(sa.String(32))
    external_id: Mapped[str] = mapped_column(sa.Text())
    edge_node_id: Mapped[str | None] = mapped_column(sa.String(128))
    facility_id: Mapped[str | None] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    installed_at: Mapped[datetime | None] = mapped_column(_at)
    retired_at: Mapped[datetime | None] = mapped_column(_at)
    created_at: Mapped[datetime] = mapped_column(_at)


class IotIdentity(Row, Base):
    """One certificate. `private_key` waits here, sealed with the tenant's key, until it was put on the device; it is
    removed when the certificate ends."""

    __tablename__ = "iot_device_identities"
    __table_args__ = (
        _of_device(ondelete="CASCADE"),
        sa.UniqueConstraint("certificate_fingerprint", name="uq_iot_device_identities_fingerprint"),
        sa.CheckConstraint("certificate_fingerprint ~ '^[a-f0-9]{64}$'", name="fingerprint"),
        sa.CheckConstraint(
            "expires_at > issued_at AND expires_at <= issued_at + interval '400 days'", name="expires_at"
        ),
        sa.CheckConstraint("revoked_at >= issued_at", name="revoked_at"),
        sa.CheckConstraint("revoked_at IS NULL OR private_key IS NULL", name="no_key_after_end"),
        sa.CheckConstraint("private_key IS NULL OR m87_valid_ciphertext(private_key)", name="private_key_sealed"),
        sa.Index("ix_iot_device_identities_tenant", "tenant_id", "device_id"),
        sa.Index(
            "uq_iot_device_identities_live", "device_id", unique=True, postgresql_where=sa.text("revoked_at IS NULL")
        ),
    )

    device_id: Mapped[str] = mapped_column(sa.String(128))
    certificate_fingerprint: Mapped[str] = mapped_column(sa.String(64))
    certificate: Mapped[str] = mapped_column(sa.Text())
    private_key: Mapped[str | None] = mapped_column(sa.Text())
    issued_at: Mapped[datetime] = mapped_column(_at)
    expires_at: Mapped[datetime] = mapped_column(_at)
    rotated: Mapped[bool] = mapped_column(sa.Boolean(), server_default=sa.false())
    revoked_at: Mapped[datetime | None] = mapped_column(_at)


class IotReading(Row, Base):
    __tablename__ = "iot_readings"
    __table_args__ = (
        _of_device(),
        sa.UniqueConstraint("device_id", "metric", "recorded_at", name="uq_iot_readings_once"),
        sa.CheckConstraint(_one_of("metric", METRICS), name="metric"),
        sa.CheckConstraint("received_at >= recorded_at", name="received_at"),
        sa.CheckConstraint("abs(value) <= 1e15 AND (metric = 'temperature_c' OR value >= 0)", name="value"),
        sa.CheckConstraint("metric <> 'humidity_percent' OR value <= 100", name="humidity"),
        sa.CheckConstraint("metric <> 'occupancy_count' OR value = floor(value)", name="occupancy"),
        sa.Index("ix_iot_readings_tenant", "tenant_id", "recorded_at"),
    )

    device_id: Mapped[str] = mapped_column(sa.String(128))
    metric: Mapped[str] = mapped_column(sa.String(24))
    value: Mapped[float] = mapped_column(sa.Double())
    recorded_at: Mapped[datetime] = mapped_column(_at)
    received_at: Mapped[datetime] = mapped_column(_at)


class IotAccessEvent(Row, Base):
    """A door event, append-only (trigger). `credential = biometric_match` is a device's yes or no, nothing more."""

    __tablename__ = "iot_access_events"
    __table_args__ = (
        _of_device(),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_iot_access_events_client"),
        sa.CheckConstraint("length(client_id) BETWEEN 1 AND 128", name="client_id"),
        sa.CheckConstraint("direction IN ('in', 'out')", name="direction"),
        sa.CheckConstraint("subject_kind IN ('visitor', 'staff', 'learner', 'vehicle')", name="subject_kind"),
        sa.CheckConstraint("credential IN ('card', 'qr', 'pin', 'biometric_match')", name="credential"),
        sa.CheckConstraint("outcome IN ('granted', 'denied')", name="outcome"),
        sa.CheckConstraint(
            "outcome = 'denied' OR subject_kind = 'visitor' OR subject_id IS NOT NULL", name="granted_subject"
        ),
        sa.CheckConstraint(
            "denied_reason IN ('card_blocked', 'out_of_hours', 'not_permitted', 'unknown_card')", name="denied_reason"
        ),
        sa.CheckConstraint("(denied_reason IS NOT NULL) = (outcome = 'denied')", name="denied"),
        sa.CheckConstraint("recorded_offline OR synced_at IS NOT NULL", name="online_synced"),
        sa.CheckConstraint("synced_at >= occurred_at", name="synced_at"),
        sa.Index("ix_iot_access_events_tenant", "tenant_id", "occurred_at"),
        sa.Index("ix_iot_access_events_device", "tenant_id", "device_id", "occurred_at"),
    )

    device_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[str] = mapped_column(sa.String(128))
    direction: Mapped[str] = mapped_column(sa.String(8))
    expires_at: Mapped[datetime | None] = mapped_column(_at)
    subject_kind: Mapped[str] = mapped_column(sa.String(16))
    subject_id: Mapped[str | None] = mapped_column(sa.String(128))
    credential: Mapped[str] = mapped_column(sa.String(16))
    outcome: Mapped[str] = mapped_column(sa.String(8))
    denied_reason: Mapped[str | None] = mapped_column(sa.String(16))
    occurred_at: Mapped[datetime] = mapped_column(_at)
    recorded_offline: Mapped[bool] = mapped_column(sa.Boolean())
    synced_at: Mapped[datetime | None] = mapped_column(_at)


class IotMeter(Row, Base):
    __tablename__ = "iot_energy_meters"
    __table_args__ = (
        _of_device(ondelete="CASCADE"),
        _ref("facility_id", "rooms"),
        sa.UniqueConstraint("device_id", name="uq_iot_energy_meters_device"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_iot_energy_meters_ref_tenant"),
        sa.CheckConstraint(
            " OR ".join(f"(utility = '{utility}' AND unit = '{unit}')" for utility, unit in UNITS.items()), name="unit"
        ),
        sa.Index("ix_iot_energy_meters_tenant", "tenant_id"),
    )

    device_id: Mapped[str] = mapped_column(sa.String(128))
    utility: Mapped[str] = mapped_column(sa.String(16))
    unit: Mapped[str] = mapped_column(sa.String(8))
    facility_id: Mapped[str | None] = mapped_column(sa.String(128))
    last_reading_at: Mapped[datetime | None] = mapped_column(_at)


class IotSuggestion(Row, Base):
    """An idea with its reasons. Accepting it changes no device (D216 rule 2)."""

    __tablename__ = "iot_energy_suggestions"
    __table_args__ = (
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("cardinality(meter_ids) BETWEEN 1 AND 10", name="meter_ids"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("action IN ('schedule_change', 'setpoint_change', 'maintenance_check')", name="action"),
        sa.CheckConstraint(_label("summary", 300), name="summary"),
        sa.CheckConstraint("estimated_saving_kwh BETWEEN 0 AND 1e15", name="saving"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'dismissed')", name="decision"),
        sa.CheckConstraint("(decided_by_staff_profile_id IS NULL) = (decision = 'pending')", name="decider"),
        sa.CheckConstraint("(decided_at IS NULL) = (decision = 'pending')", name="decided_at"),
        sa.CheckConstraint("decided_at >= created_at", name="decided_after"),
        sa.Index("ix_iot_energy_suggestions_tenant", "tenant_id", "created_at"),
    )

    meter_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.String(128)))
    action: Mapped[str] = mapped_column(sa.String(24))
    summary: Mapped[str] = mapped_column(sa.Text())
    estimated_saving_kwh: Mapped[float | None] = mapped_column(sa.Double())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(_at)
    created_at: Mapped[datetime] = mapped_column(_at)
