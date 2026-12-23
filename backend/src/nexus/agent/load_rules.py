"""What a whole backup or tenant needs around its load (NEX-737): cross-table rules and automatic numbers.

PostgreSQL runs a CHECK for each row as it arrives, even with `session_replication_role = replica`. A rule such as
"the decider is a staff member" (`m87_staff`) then fails while the staff rows are still to come. The rules are dropped
and put back in the caller's transaction, so a failed load leaves them as they were.

Loaded rows keep their own automatic numbers (`list_order`, `wallet_entries.seq`), but the counter behind the column
does not move: the next row would get number 1 and sort before the old ones. `advance_identities` moves it on.
"""

import logging

import psycopg
from psycopg import sql

log = logging.getLogger("nexus.agent.restore")

# A rule can only depend on other rows through a function that is not IMMUTABLE.
_FIND = """
SELECT c.conrelid::regclass::text, c.conname, pg_get_constraintdef(c.oid), c.convalidated
FROM pg_constraint c
WHERE c.contype = 'c' AND c.connamespace = 'public'::regnamespace AND EXISTS (
    SELECT 1 FROM pg_depend d JOIN pg_proc p ON p.oid = d.refobjid
    WHERE d.classid = 'pg_constraint'::regclass AND d.objid = c.oid
        AND d.refclassid = 'pg_proc'::regclass AND p.provolatile <> 'i')
ORDER BY 1, 2
"""


def cross_table_checks(conn: psycopg.Connection) -> list[tuple[str, str, str, bool]]:
    """`(table, name, definition, validated)` of every CHECK whose function may read other rows."""
    return [(str(t), str(n), str(d), bool(v)) for t, n, d, v in conn.execute(_FIND).fetchall()]


def lift_cross_table_checks(conn: psycopg.Connection) -> list[tuple[str, str, str, bool]]:
    """Drops those rules for the rest of the transaction; hand the result to `restore_cross_table_checks`."""
    checks = cross_table_checks(conn)
    for table, name, _, _ in checks:
        conn.execute(sql.SQL("ALTER TABLE {} DROP CONSTRAINT {}").format(sql.Identifier(table), sql.Identifier(name)))
    return checks


def restore_cross_table_checks(conn: psycopg.Connection, checks: list[tuple[str, str, str, bool]]) -> None:
    """Puts the rules back for every later write, and checks the rows that were loaded.

    A row that only breaks a rule because *another* row changed after it was written was allowed in the source, so it
    does not stop the load: that rule stays `NOT VALID`.
    """
    for table, name, definition, validated in checks:
        ids = {"t": sql.Identifier(table), "n": sql.Identifier(name)}
        rule = sql.SQL(definition.removesuffix(" NOT VALID"))  # from pg_get_constraintdef
        conn.execute(sql.SQL("ALTER TABLE {t} ADD CONSTRAINT {n} {rule} NOT VALID").format(**ids, rule=rule))
        if not validated:
            continue
        try:
            with conn.transaction():
                conn.execute(sql.SQL("ALTER TABLE {t} VALIDATE CONSTRAINT {n}").format(**ids))
        except psycopg.errors.CheckViolation:
            log.warning("restore: rule %s of %s holds for new rows only", name, table)


def advance_identities(conn: psycopg.Connection) -> None:
    """Every automatic number continues after the highest one in its table; a counter never goes back."""
    columns = conn.execute(
        "SELECT table_name, column_name, pg_get_serial_sequence(quote_ident(table_name), column_name) "
        "FROM information_schema.columns WHERE table_schema = 'public' AND is_identity = 'YES'"
    ).fetchall()
    for table, column, sequence in columns:
        names = {"t": sql.Identifier(table), "c": sql.Identifier(column), "s": sql.Identifier(*sequence.split("."))}
        conn.execute(
            sql.SQL(
                "SELECT setval(%s, m.top) FROM (SELECT max({c}) AS top FROM {t}) m, {s} q "
                "WHERE m.top IS NOT NULL AND (m.top > q.last_value OR NOT q.is_called)"
            ).format(**names),
            (sequence,),
        )
