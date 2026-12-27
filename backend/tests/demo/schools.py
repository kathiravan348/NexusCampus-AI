"""The institutions as the tests use them (NEX-907)."""

from dataclasses import replace

from nexus.demo.institutions import Institution
from nexus.demo.run import INSTITUTIONS

#: Students in a class of the university; with all 12,000 one test process needs 8 GB of memory.
FEW = 16


def _tested(one: Institution) -> Institution:
    if one.key != "university":
        return one
    # Fewer students pay more, so that the university can pay its staff.
    fees = {level: {kind: rupees * 40 // FEW for kind, rupees in kinds.items()} for level, kinds in one.fees.items()}
    return replace(one, levels=tuple(replace(level, size=FEW) for level in one.levels), fees=fees)


TESTED = {key: _tested(one) for key, one in INSTITUTIONS.items()}
