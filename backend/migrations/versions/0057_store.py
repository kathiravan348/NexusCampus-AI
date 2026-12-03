"""Store M43 products, coupons, orders, subscriptions and affiliates (NEX-320)."""

from alembic import op

revision = "0057_store"
down_revision = "0056_session_courses"
branch_labels = None
depends_on = None

TABLES = (
    "store_products",
    "store_product_refs",
    "coupons",
    "coupon_products",
    "affiliates",
    "store_orders",
    "store_order_lines",
    "store_subscriptions",
    "affiliate_conversions",
)
POLICY = "tenant_id = current_setting('app.tenant_id', true)"
EMAIL = (
    """COLLATE "C" ~ '^(?![.])(?!.*[.][.])[A-Za-z0-9_''+.-]*[A-Za-z0-9_+-]@"""
    "([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'"
)


def _products_and_coupons() -> None:
    op.execute("""
        CREATE TABLE store_products (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            institution_id varchar(128) NOT NULL,
            kind varchar(12) NOT NULL, slug varchar(80) NOT NULL,
            title varchar(200) NOT NULL, description varchar(10000) NOT NULL,
            copy_source varchar(8) NOT NULL,
            price bigint NOT NULL, currency varchar(3) NOT NULL,
            compare_at_price bigint,
            billing_interval varchar(5), trial_days integer,
            status varchar(9) NOT NULL,
            published_by_staff_profile_id varchar(128),
            created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
            request_keys varchar(64)[] DEFAULT '{}' NOT NULL,
            CONSTRAINT uq_store_products_ref_tenant UNIQUE (id, tenant_id),
            CONSTRAINT uq_store_products_slug UNIQUE (tenant_id, slug),
            FOREIGN KEY (institution_id, tenant_id) REFERENCES institutions (id, tenant_id),
            FOREIGN KEY (published_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
            CONSTRAINT ck_store_products_kind_valid
                CHECK (kind IN ('course', 'session_pack', 'bundle', 'subscription')),
            CONSTRAINT ck_store_products_slug_valid CHECK (slug ~ '^[a-z0-9-]{3,80}$'),
            CONSTRAINT ck_store_products_text_valid CHECK (
                title = btrim(title) AND length(title) >= 1 AND description = btrim(description)),
            CONSTRAINT ck_store_products_copy_source_valid CHECK (copy_source IN ('manual', 'ai_draft')),
            CONSTRAINT ck_store_products_price_valid CHECK (
                price BETWEEN 0 AND 9007199254740991 AND currency ~ '^[A-Z]{3}$'),
            CONSTRAINT ck_store_products_compare_at_valid CHECK (
                compare_at_price > price AND compare_at_price BETWEEN 0 AND 9007199254740991),
            CONSTRAINT ck_store_products_billing_valid CHECK (
                (kind = 'subscription') = (billing_interval IS NOT NULL)
                AND (kind = 'subscription') = (trial_days IS NOT NULL)
                AND billing_interval IN ('month', 'year') AND trial_days BETWEEN 0 AND 90),
            CONSTRAINT ck_store_products_status_valid CHECK (status IN ('draft', 'published', 'archived')),
            CONSTRAINT ck_store_products_publisher_valid CHECK (
                status = 'archived' OR (status = 'published') = (published_by_staff_profile_id IS NOT NULL)),
            CONSTRAINT ck_store_products_timestamps_valid CHECK (updated_at >= created_at)
        )
    """)
    op.execute("""
        CREATE TABLE store_product_refs (
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            product_id varchar(128) NOT NULL,
            position integer NOT NULL, ref_id varchar(128) NOT NULL,
            PRIMARY KEY (tenant_id, product_id, position),
            FOREIGN KEY (product_id, tenant_id) REFERENCES store_products (id, tenant_id),
            CONSTRAINT uq_store_product_refs_ref UNIQUE (product_id, tenant_id, ref_id),
            CONSTRAINT ck_store_product_refs_position_valid CHECK (position BETWEEN 1 AND 20),
            CONSTRAINT ck_store_product_refs_ref_valid CHECK (length(ref_id) > 0)
        )
    """)
    op.create_index("ix_store_product_refs_lookup", "store_product_refs", ["tenant_id", "ref_id"])
    op.execute("""
        CREATE TABLE coupons (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            code varchar(32) NOT NULL, kind varchar(7) NOT NULL,
            percent_bps integer, amount bigint, currency varchar(3),
            valid_from timestamptz NOT NULL, valid_until timestamptz,
            max_redemptions bigint, redemptions bigint NOT NULL, active boolean NOT NULL,
            request_keys varchar(64)[] DEFAULT '{}' NOT NULL,
            CONSTRAINT uq_coupons_ref_tenant UNIQUE (id, tenant_id),
            CONSTRAINT ck_coupons_code_valid CHECK (code ~ '^[A-Z0-9-]{4,32}$'),
            CONSTRAINT ck_coupons_percent_valid CHECK (
                kind IN ('percent', 'amount') AND (kind = 'percent') = (percent_bps IS NOT NULL)
                AND percent_bps BETWEEN 1 AND 10000),
            CONSTRAINT ck_coupons_amount_valid CHECK (
                (kind = 'amount') = (amount IS NOT NULL) AND (kind = 'amount') = (currency IS NOT NULL)
                AND amount BETWEEN 1 AND 9007199254740991 AND currency ~ '^[A-Z]{3}$'),
            CONSTRAINT ck_coupons_validity_valid CHECK (valid_until > valid_from),
            CONSTRAINT ck_coupons_redemptions_valid CHECK (
                redemptions BETWEEN 0 AND 9007199254740991 AND max_redemptions BETWEEN 1 AND 9007199254740991
                AND redemptions <= max_redemptions)
        )
    """)
    op.execute("""
        CREATE TABLE coupon_products (
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            coupon_id varchar(128) NOT NULL,
            position integer NOT NULL, product_id varchar(128) NOT NULL,
            PRIMARY KEY (tenant_id, coupon_id, position),
            FOREIGN KEY (coupon_id, tenant_id) REFERENCES coupons (id, tenant_id),
            FOREIGN KEY (product_id, tenant_id) REFERENCES store_products (id, tenant_id),
            CONSTRAINT uq_coupon_products_product UNIQUE (coupon_id, tenant_id, product_id),
            CONSTRAINT ck_coupon_products_position_valid CHECK (position BETWEEN 1 AND 50)
        )
    """)


def _orders_and_affiliates() -> None:
    op.execute(f"""
        CREATE TABLE affiliates (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            name varchar(200) NOT NULL, code varchar(32) NOT NULL,
            commission_bps integer NOT NULL, payout_email varchar(254) NOT NULL, status varchar(6) NOT NULL,
            CONSTRAINT uq_affiliates_ref_tenant UNIQUE (id, tenant_id),
            CONSTRAINT ck_affiliates_name_valid CHECK (name = btrim(name) AND length(name) >= 1),
            CONSTRAINT ck_affiliates_code_valid CHECK (code ~ '^[A-Z0-9-]{{4,32}}$'),
            CONSTRAINT ck_affiliates_commission_valid CHECK (commission_bps BETWEEN 1 AND 5000),
            CONSTRAINT ck_affiliates_email_valid CHECK (payout_email {EMAIL}),
            CONSTRAINT ck_affiliates_status_valid CHECK (status IN ('active', 'paused'))
        )
    """)
    op.execute(f"""
        CREATE TABLE store_orders (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            buyer_profile_id varchar(128), buyer_email varchar(254) NOT NULL,
            learner_profile_id varchar(128), coupon_id varchar(128),
            subtotal bigint NOT NULL, discount_total bigint NOT NULL,
            tax_total bigint NOT NULL, total bigint NOT NULL, currency varchar(3) NOT NULL,
            status varchar(9) NOT NULL,
            provider varchar(32) NOT NULL, gateway_reference varchar(200),
            affiliate_id varchar(128),
            paid_at timestamptz, created_at timestamptz NOT NULL,
            request_keys varchar(64)[] DEFAULT '{{}}' NOT NULL,
            CONSTRAINT uq_store_orders_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (buyer_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
            FOREIGN KEY (learner_profile_id, tenant_id) REFERENCES learners (id, tenant_id),
            FOREIGN KEY (coupon_id, tenant_id) REFERENCES coupons (id, tenant_id),
            FOREIGN KEY (affiliate_id, tenant_id) REFERENCES affiliates (id, tenant_id),
            CONSTRAINT ck_store_orders_email_valid CHECK (buyer_email {EMAIL}),
            CONSTRAINT ck_store_orders_total_valid CHECK (
                subtotal BETWEEN 0 AND 9007199254740991 AND discount_total BETWEEN 0 AND 9007199254740991
                AND tax_total BETWEEN 0 AND 9007199254740991 AND total BETWEEN 0 AND 9007199254740991
                AND currency ~ '^[A-Z]{{3}}$' AND total = subtotal - discount_total + tax_total),
            CONSTRAINT ck_store_orders_status_valid CHECK (
                status IN ('pending', 'paid', 'fulfilled', 'refunded', 'cancelled', 'failed')),
            CONSTRAINT ck_store_orders_paid_at_valid CHECK (
                (status IN ('paid', 'fulfilled', 'refunded')) = (paid_at IS NOT NULL)),
            CONSTRAINT ck_store_orders_provider_valid CHECK (provider ~ '^[a-z][a-z0-9_-]{{1,31}}$'),
            CONSTRAINT ck_store_orders_reference_valid CHECK (
                gateway_reference = btrim(gateway_reference) AND length(gateway_reference) >= 1)
        )
    """)
    op.execute("""
        CREATE TABLE store_order_lines (
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            order_id varchar(128) NOT NULL,
            position integer NOT NULL, product_id varchar(128) NOT NULL,
            unit_price bigint NOT NULL, quantity integer NOT NULL, discount bigint NOT NULL,
            PRIMARY KEY (tenant_id, order_id, position),
            FOREIGN KEY (order_id, tenant_id) REFERENCES store_orders (id, tenant_id),
            FOREIGN KEY (product_id, tenant_id) REFERENCES store_products (id, tenant_id),
            CONSTRAINT ck_store_order_lines_position_valid CHECK (position BETWEEN 1 AND 20),
            CONSTRAINT ck_store_order_lines_quantity_valid CHECK (quantity BETWEEN 1 AND 10),
            CONSTRAINT ck_store_order_lines_amount_valid CHECK (
                unit_price BETWEEN 0 AND 9007199254740991 AND discount BETWEEN 0 AND 9007199254740991
                AND discount <= unit_price * quantity)
        )
    """)
    op.execute("""
        CREATE TABLE store_subscriptions (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            product_id varchar(128) NOT NULL, learner_profile_id varchar(128) NOT NULL,
            status varchar(9) NOT NULL,
            current_period_start timestamptz NOT NULL, current_period_end timestamptz NOT NULL,
            cancel_at_period_end boolean NOT NULL,
            provider varchar(32) NOT NULL, external_subscription_id varchar(200),
            FOREIGN KEY (product_id, tenant_id) REFERENCES store_products (id, tenant_id),
            FOREIGN KEY (learner_profile_id, tenant_id) REFERENCES learners (id, tenant_id),
            CONSTRAINT ck_store_subscriptions_status_valid CHECK (
                status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
            CONSTRAINT ck_store_subscriptions_period_valid CHECK (current_period_end > current_period_start),
            CONSTRAINT ck_store_subscriptions_provider_valid CHECK (provider ~ '^[a-z][a-z0-9_-]{1,31}$'),
            CONSTRAINT ck_store_subscriptions_reference_valid CHECK (
                external_subscription_id = btrim(external_subscription_id) AND length(external_subscription_id) >= 1)
        )
    """)
    op.execute("""
        CREATE TABLE affiliate_conversions (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            affiliate_id varchar(128) NOT NULL, order_id varchar(128) NOT NULL,
            commission bigint NOT NULL, currency varchar(3) NOT NULL,
            status varchar(8) NOT NULL,
            FOREIGN KEY (affiliate_id, tenant_id) REFERENCES affiliates (id, tenant_id),
            FOREIGN KEY (order_id, tenant_id) REFERENCES store_orders (id, tenant_id),
            CONSTRAINT uq_affiliate_conversions_order UNIQUE (tenant_id, order_id),
            CONSTRAINT ck_affiliate_conversions_commission_valid CHECK (
                commission BETWEEN 0 AND 9007199254740991 AND currency ~ '^[A-Z]{3}$'),
            CONSTRAINT ck_affiliate_conversions_status_valid
                CHECK (status IN ('pending', 'approved', 'paid', 'reversed'))
        )
    """)


def _check_children(parent: str, child: str, fk: str, columns: str, invalid: str) -> None:
    # Parent and children can be written together. Recheck both parents when a child moves.
    name = f"m43_check_{child}"
    check = f"""
        PERFORM 1 FROM public.{parent} WHERE (tenant_id, id) = (tid, pid) FOR NO KEY UPDATE;
        IF FOUND AND EXISTS (
            SELECT 1 FROM public.{parent} AS p
            WHERE (p.tenant_id, p.id) = (tid, pid) AND ({invalid})
        ) THEN
            RAISE check_violation USING MESSAGE = 'Invalid {child}', CONSTRAINT = '{name}';
        END IF;
    """
    op.execute(f"""
        CREATE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        DECLARE tid varchar; pid varchar;
        BEGIN
            IF TG_TABLE_NAME = '{parent}' THEN
                tid := NEW.tenant_id; pid := NEW.id;
                {check}
            ELSE
                IF TG_OP <> 'INSERT' THEN
                    tid := OLD.tenant_id; pid := OLD.{fk};
                    {check}
                END IF;
                IF TG_OP <> 'DELETE' AND (NEW.tenant_id, NEW.{fk}) IS DISTINCT FROM (tid, pid) THEN
                    tid := NEW.tenant_id; pid := NEW.{fk};
                    {check}
                END IF;
            END IF;
            RETURN NULL;
        END;
        $$
    """)
    for table, events in (
        (parent, f"INSERT OR UPDATE OF {columns}"),
        (child, "INSERT OR UPDATE OR DELETE"),
    ):
        op.execute(f"""
            CREATE CONSTRAINT TRIGGER {name} AFTER {events} ON {table}
            DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {name}()
        """)


def upgrade() -> None:
    _products_and_coupons()
    _orders_and_affiliates()
    _check_children(
        "store_products",
        "store_product_refs",
        "product_id",
        "kind",
        """NOT (SELECT count(*) > 0 AND NOT coalesce(bool_or(p.kind = 'bundle' AND r.ref_id = p.id), false)
                FROM public.store_product_refs AS r WHERE (r.tenant_id, r.product_id) = (tid, pid))""",
    )
    _check_children(
        "store_orders",
        "store_order_lines",
        "order_id",
        "subtotal, discount_total",
        """NOT (SELECT count(*) > 0 AND sum(l.unit_price * l.quantity) = p.subtotal
                    AND sum(l.discount) = p.discount_total
                FROM public.store_order_lines AS l WHERE (l.tenant_id, l.order_id) = (tid, pid))""",
    )
    for table in TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({POLICY}) WITH CHECK ({POLICY})")
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, published_by_staff_profile_id, updated_at, request_keys) ON store_products TO nexus_app"
    )
    op.execute("GRANT UPDATE (active, request_keys) ON coupons TO nexus_app")
    op.execute("GRANT UPDATE (status, request_keys) ON store_orders TO nexus_app")
    op.execute("GRANT UPDATE (status) ON affiliate_conversions TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m43_check_store_order_lines()")
    op.execute("DROP FUNCTION m43_check_store_product_refs()")
