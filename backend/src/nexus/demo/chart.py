"""The accounts of a school in India (NEX-919); the ones for each kind of fee are added by `books.py`."""

CASH, BANK, OWED, LAND, WEAR = "1010", "1020", "1100", "1510", "1590"
TO_PAY, WITHHELD, LOAN, FUND, RESULT = "2010", "2020", "2500", "3010", "3020"
SALARIES, SCHOOL_SHARE, INTEREST, WORN, GIVEN_BACK = "5010", "5020", "5180", "5190", "5200"
ON_CARDS, COUNTER, TRIPS, GIFTS = "2030", "4500", "4510", "4520"
EQUIPMENT = "1500"

#: Code, name, kind and the account above.
CHART = (
    ("1000", "Money", "asset", ""),
    (CASH, "Cash in the office", "asset", "1000"),
    (BANK, "Bank, current account", "asset", "1000"),
    (OWED, "Fees to come in", "asset", ""),
    (EQUIPMENT, "Furniture, equipment and buses", "asset", ""),
    (LAND, "Buildings", "asset", ""),
    (WEAR, "Wear of buildings and equipment", "asset", ""),
    (TO_PAY, "Bills to pay", "liability", ""),
    (WITHHELD, "Taken from salaries, to hand over", "liability", ""),
    (ON_CARDS, "Money of families on campus cards", "liability", ""),
    (LOAN, "Bank loan for the new block", "liability", ""),
    (FUND, "School fund", "equity", ""),
    (RESULT, "Results of earlier years", "equity", ""),
    ("4000", "Fees", "income", ""),
    (COUNTER, "Canteen and school shop", "income", ""),
    (TRIPS, "Trips, paid by families", "income", ""),
    (GIFTS, "Gifts of former students and friends", "income", ""),
    ("5000", "Running costs", "expense", ""),
    (SALARIES, "Salaries", "expense", ""),
    (SCHOOL_SHARE, "Provident fund and insurance, share of the school", "expense", ""),
    ("5100", "Electricity", "expense", "5000"),
    ("5110", "Buses: diesel and workshop", "expense", "5000"),
    ("5120", "Internet and phones", "expense", "5000"),
    ("5130", "Supplies and small equipment", "expense", "5000"),
    ("5135", "Textbooks for the learners", "expense", "5000"),
    ("5140", "Repairs of buildings and equipment", "expense", "5000"),
    ("5145", "Cleaning and night watch", "expense", "5000"),
    ("5150", "Exams and board fees", "expense", "5000"),
    ("5160", "Events and celebrations", "expense", "5000"),
    ("5170", "Insurance, taxes and permits", "expense", "5000"),
    (INTEREST, "Interest on the loan", "expense", "5000"),
    (WORN, "Wear of the year", "expense", ""),
    (GIVEN_BACK, "Fees paid back", "expense", ""),
    ("5220", "Canteen: food and gas", "expense", "5000"),
    ("5230", "School shop: goods", "expense", "5000"),
    ("5240", "Trips: tickets and fuel", "expense", "5000"),
    ("5210", "Bank charges", "expense", "5000"),
)
