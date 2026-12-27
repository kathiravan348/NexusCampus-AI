"""What the university of the demo does research on (NEX-907): every topic, sponsor, journal and guest is invented."""

from nexus.demo.college_life import Research

RESEARCH = Research(
    #: Department → titles; after `|` who takes part, for the ethics committee.
    topics={
        "CSE": ("Speech recognition for Tamil dialects|people", "Sharing hospital data without names",
                "Traffic lights that learn", "Small language models for school books", "Finding faults in smart "
                "meters"),
        "ECE": ("Sensors for soil moisture", "A cheap hearing test on the phone|people", "Radio links along the coast",
                "Low-power chips for wearables"),
        "EEE": ("Solar pumps for small farms", "Charging points in apartment blocks", "Batteries after their first "
        "life"),
        "MEC": ("Quieter pumps", "Parts from recycled aluminium", "Cooling without electricity"),
        "CIV": ("Bricks from demolition waste", "Rain gardens against street floods", "Cracks in old bridges"),
        "TAM": ("Folk songs of the delta districts|people", "Letters in palm-leaf books", "Children's rhymes in "
        "towns|children"),
        "ENG": ("Reading in a second language|children", "Women writers of the south"),
        "HIS": ("Old harbours of the coast", "Markets along the Kaveri"),
        "ECO": ("Savings groups of women|people", "Prices of vegetables after storms"),
        "COM": ("Digital payment in small shops|people", "Family firms in the third generation|people"),
        "MAT": ("Waves in thin plates", "Counting in very large networks"),
        "PHY": ("Thin films for solar cells", "Light from new crystals"),
        "CHE": ("Dyes that water can carry away safely", "Catalysts from rice husk"),
        "NUR": ("Sleep of night nurses|people", "Hand hygiene in small clinics|people"),
        "PTH": ("Back pain of weavers|people", "Balance training after sixty|people"),
        "ALH": ("Faster blood group cards|people", "Lower dose in chest X-rays"),
    },
    tracks={"CSE": ("CSE", "MCS"), "ECE": ("ECE", "MVL"), "EEE": ("EEE",), "MEC": ("MEC",), "CIV": ("CIV", "MSE"),
            "TAM": ("MTA",), "ENG": ("MEN",), "HIS": ("MTA",), "ECO": ("BEC",), "COM": ("MCM", "MBA"),
            "MAT": ("MMA",), "PHY": ("BPH",), "CHE": ("MCH",), "NUR": ("BSN",), "PTH": ("BPT",),
            "ALH": ("BML", "BRD")},
    sponsors=("State fund for applied research (demo)", "Coastal science trust (demo)", "Neithal Foundation",
              "National council for young researchers (demo)", "Kurinji Motors", "Karunai Health Trust"),
    venues=("Journal of Applied Studies, South (demo)", "Conference on Science for Towns (demo)",
            "Coromandel Review (demo)", "Meeting of Young Researchers (demo)", "Letters on Materials, India (demo)"),
    guests=("R. Anandhi, Coastal science trust", "P. Muthuraman, Neithal Foundation", "S. Devika, Karunai Hospitals"),
)  # fmt: skip
