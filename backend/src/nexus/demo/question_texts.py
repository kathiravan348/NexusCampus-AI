"""Questions with one right answer for each subject of a school (M33, NEX-912): the right one stands first."""

SCHOOL_QUESTIONS: dict[str, tuple[str, ...]] = {
    "TAM": (
        "தமிழ் எழுத்துகளில் உயிரெழுத்துகள் எத்தனை?|12|18|247|10",
        "'பகல்' என்ற சொல்லின் எதிர்ச்சொல் எது?|இரவு|காலை|மாலை|நண்பகல்",
        "திருக்குறளில் எத்தனை அதிகாரங்கள் உள்ளன?|133|108|100|1330",
        "'மரங்கள்' என்பது எவ்வகைச் சொல்?|பன்மை|ஒருமை|வினை|உரிச்சொல்",
    ),
    "ENG": (
        "Choose the past tense of 'go'.|went|goed|gone|going",
        "Which word is a noun?|river|quickly|sing|beautiful",
        "Report this: 'I am tired,' she said.|She said she was tired.|She said I am tired.|She says I was.|She tells.",
        "Choose the opposite of 'ancient'.|modern|old|early|large",
    ),
    "MAT": (
        "What is 15% of 200?|30|15|45|20",
        "The angles of a triangle add up to|180 degrees|90 degrees|360 degrees|270 degrees",
        "Which number is prime?|29|27|21|33",
        "If 3x + 4 = 19, then x is|5|3|7|15",
    ),
    "SCI": (
        "Plants take in which gas to make food?|carbon dioxide|oxygen|nitrogen|hydrogen",
        "The unit of force is|newton|joule|watt|metre",
        "Which part of the blood helps it to clot?|platelets|red cells|white cells|plasma water",
        "Water boils at sea level at|100 degrees Celsius|80 degrees Celsius|120 degrees Celsius|90 degrees Celsius",
    ),
    "SOC": (
        "The Constitution of India came into force in|1950|1947|1935|1962",
        "Which is the longest river that flows through Tamil Nadu?|Kaveri|Vaigai|Palar|Thamirabarani",
        "The lines that run from pole to pole on a map are called|longitudes|latitudes|contours|borders",
        "Who elects the members of a village panchayat?|the voters|the collector|the governor|the police",
    ),
    "PHY": (
        "The unit of electric charge is|coulomb|ampere|volt|ohm",
        "A body in free fall has a constant|acceleration|speed|momentum|kinetic energy",
        "Resistances of 4 and 4 ohms in parallel give|2 ohms|8 ohms|4 ohms|16 ohms",
        "Light bends when it enters glass because its|speed changes|colour changes|frequency changes|charge changes",
    ),
    "CHE": (
        "The pH of a neutral solution at 25 degrees Celsius is|7|0|14|1",
        "The atomic number is the number of|protons|neutrons|protons and neutrons|shells",
        "Which is an alkane?|ethane|ethene|ethyne|benzene",
        "One mole of any gas at STP takes up about|22.4 litres|1 litre|44.8 litres|11.2 litres",
    ),
    "BIO": (
        "The powerhouse of the cell is the|mitochondrion|nucleus|ribosome|vacuole",
        "DNA holds adenine paired with|thymine|cytosine|guanine|uracil",
        "Insulin is made in the|pancreas|liver|kidney|thyroid",
        "Which vessel carries blood away from the heart?|artery|vein|capillary|lymph vessel",
    ),
    "CSC": (
        "Which keyword defines a function in Python?|def|func|function|define",
        "The binary number 1010 is in decimal|10|8|12|5",
        "Which SQL word reads rows from a table?|SELECT|UPDATE|INSERT|CREATE",
        "len([3, 5, 7]) gives|3|15|7|2",
    ),
    "ACC": (
        "Assets less liabilities equal|capital|income|sales|expenses",
        "Goods bought on credit are written first in the|purchases book|cash book|sales book|bank statement",
        "Depreciation is a|loss in value of an asset|rise in capital|kind of income|bank charge",
        "A trial balance checks that|debits equal credits|there is a profit|cash is in hand|stock is counted",
    ),
    "COM": (
        "A business owned by one person is a|sole proprietorship|partnership|company|cooperative",
        "Buying from another country is called|import|export|entrepot|retail",
        "Which one is a function of management?|planning|painting|mining|farming",
        "GST is a tax on|goods and services|income only|land only|inheritance",
    ),
    "ECO": (
        "When the price rises, the demand usually|falls|rises|stays the same|doubles",
        "GDP measures the|value of what a country produces|number of people|size of the army|amount of gold",
        "The central bank of India is the|Reserve Bank of India|State Bank of India|Ministry of Finance|NABARD",
        "A market with one seller is a|monopoly|duopoly|perfect market|cooperative",
    ),
    "BMA": (
        "The mean of 4, 6 and 11 is|7|6|11|21",
        "Simple interest on 1,000 rupees at 5% for 2 years is|100 rupees|50 rupees|1,100 rupees|10 rupees",
        "The middle value of ordered data is the|median|mode|mean|range",
        "The probability of a sure event is|1|0|0.5|100",
    ),
}
