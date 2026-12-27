"""Clubs, events, teams, trips and drills of the Matric school (NEX-911): invented, days are school days."""

from nexus.demo.campus_plan import Club, Drill, Occasion, Team, Trip

HOUSES = (("Kurinji", "#7B4FA3"), ("Mullai", "#2E8B57"), ("Marutham", "#D4A017"), ("Neithal", "#1F77B4"))
CLUBS = (
    Club("Science club", "Science", "Friday, 16:00", 38, "BTT", 11),
    Club("Tamil literary circle", "Language", "Wednesday, 16:00", 30, "BTT", 11),
    Club("Eco club", "Service", "Saturday, 12:30", 45, "BTT", 10),
    Club("Chess club", "Games", "Tuesday, 16:00", 26, "PRT", 8),
    Club("Art and craft", "Arts", "Thursday, 16:00", 34, "PRT", 7),
    Club("Music group", "Arts", "Monday, 16:00", 24, "PRT", 8),
    Club("Robotics", "Science", "Friday, 16:00", 20, "PGT", 13),
    Club("Quiz club", "Academic", "Wednesday, 16:00", 28, "PGT", 12),
    Club("Scouts and guides", "Service", "Saturday, 12:30", 48, "PET", 11),
)
_ALL, _PARENTS = ("learners", "staff"), ("learners", "staff", "guardians")
OCCASIONS = (
    Occasion(12, "Election of the learners' council", "academic", "School hall", "10:00", "12:00", _ALL),
    Occasion(30, "Reading week", "academic", "Library", "09:30", "15:00", _ALL),
    Occasion(48, "Science exhibition", "academic", "School hall", "09:30", "15:30", _PARENTS, 0.08, (50, 30, 20)),
    Occasion(62, "Quiz between the houses", "academic", "School hall", "14:00", "16:00", _ALL, 0.05, (40, 25, 15)),
    Occasion(78, "Drawing competition", "cultural", "Art room", "10:00", "13:00", _ALL, 0.07, (30, 20, 10)),
    Occasion(96, "Food festival", "community", "School ground", "10:00", "14:00", _PARENTS, 0.2),
    Occasion(112, "Sports day", "sports", "School ground", "08:30", "16:00", _PARENTS, 0.3, (100, 70, 40)),
    Occasion(128, "Tree planting", "community", "School garden", "15:00", "16:30", _ALL, 0.05),
    Occasion(140, "Talk on careers after Class 12", "academic", "Seminar hall", "14:00", "16:00", _PARENTS, 0.06),
    Occasion(150, "Open day for new families", "open_day", "Main block", "10:00", "13:00", ("guardians", "public")),
    Occasion(160, "Music and dance evening", "cultural", "School hall", "16:30", "19:30", _PARENTS, 0.12, (60, 40, 20)),
    Occasion(185, "Annual day", "cultural", "School ground", "16:00", "20:00", _PARENTS, 0.15),
    Occasion(200, "Farewell for Class 12", "other", "School hall", "14:00", "17:00", _ALL),
)
RIVALS = (
    "Thenmalai Matric School",
    "Pasumai Hills School",
    "Karuvelam Higher Secondary School",
    "Vellaru Model School",
    "Sengodi Public School",
)
_KABADDI = ("Raider", "Defender", "All-rounder")
_CRICKET = ("Batter", "Bowler", "Wicketkeeper", "All-rounder")
TEAMS = (
    Team("Cricket", "Cricket, under 17", "U17", "mixed", (14, 17), 15, "run", 120, 210, _CRICKET, (2, 4)),
    Team("Kabaddi", "Kabaddi, boys", "U17", "boys", (13, 17), 12, "point", 28, 46, _KABADDI, (1, 3)),
    Team("Kho-kho", "Kho-kho, girls", "U14", "girls", (11, 14), 12, "point", 14, 24, ("Chaser", "Runner"), (1, 4)),
    Team(
        "Volleyball", "Volleyball, girls", "U17", "girls", (14, 17), 12, "point", 48, 75, ("Setter", "Hitter"), (2, 5)
    ),
    Team(
        "Football",
        "Football, under 14",
        "U14",
        "mixed",
        (11, 14),
        16,
        "goal",
        1,
        5,
        ("Forward", "Back", "Keeper"),
        (3, 5),
    ),
    Team("Badminton", "Badminton", "U17", "mixed", (12, 17), 10, "point", 30, 63, ("Singles", "Doubles"), (1, 5)),
)
_ROAD = ("Traffic at the bus stop", 2, 4, "Leave the bus on the side of the path, one teacher at each door.")
_LOST = ("A learner gets lost", 2, 4, "Groups of twelve with one adult; count at every stop.")
_HEAT = ("Heat", 3, 2, "Caps and water bottles; a rest in the shade every hour.")
_WATER = ("Deep water", 2, 5, "Stay behind the rail; nobody goes near the water without a teacher.")
TRIPS = (
    Trip("Visit to the post office and the park", "Head post office, Madurai", "2", 28, "09:30", "12:30", 120,
         (("09:30", "School gate", "Get on the bus"), ("10:00", "Post office", "See how a letter travels"),
          ("12:15", "School gate", "Back at school")), (_ROAD, _LOST)),
    Trip("Palace and museum", "Old palace, Madurai", "5", 55, "09:00", "15:00", 260,
         (("09:00", "School gate", "Get on the bus"), ("10:00", "Palace", "Guided walk"),
          ("12:30", "Garden", "Lunch"), ("14:45", "School gate", "Back at school")), (_ROAD, _LOST, _HEAT)),
    Trip("Science centre", "District science centre, Tirunelveli", "8", 90, "07:00", "19:00", 540,
         (("07:00", "School gate", "Get on the bus"), ("10:30", "Science centre", "Planetarium and experiments"),
          ("13:00", "Dining hall", "Lunch"), ("18:45", "School gate", "Back at school")), (_ROAD, _LOST, _HEAT)),
    Trip("Dam and hydropower station", "Vaigai dam", "9", 122, "08:00", "17:00", 420,
         (("08:00", "School gate", "Get on the bus"), ("10:00", "Dam", "How water makes electricity"),
          ("12:30", "Park", "Lunch"), ("16:45", "School gate", "Back at school")), (_ROAD, _WATER, _HEAT)),
    Trip("Farm day", "Model farm near Melur", "3", 135, "09:00", "14:30", 180,
         (("09:00", "School gate", "Get on the bus"), ("10:00", "Farm", "Seeds, cows and compost"),
          ("12:30", "Shed", "Lunch"), ("14:15", "School gate", "Back at school")), (_ROAD, _HEAT)),
    Trip("Visit to a textile mill", "Textile mill, Madurai", "11", 148, "09:00", "15:30", 200,
         (("09:00", "School gate", "Get on the bus"), ("10:00", "Mill", "From cotton to cloth"),
          ("13:00", "Canteen of the mill", "Lunch"), ("15:15", "School gate", "Back at school")),
         (_ROAD, ("Moving machines", 2, 5, "Stay on the marked path; hair and scarves tied back.")),
         "industrial_visit"),
    Trip("Hill walk and nature camp", "Foot of the Sirumalai hills", "7", 172, "06:30", "18:30", 480,
         (("06:30", "School gate", "Get on the bus"), ("09:00", "Forest gate", "Walk with the ranger"),
          ("13:00", "Camp ground", "Lunch"), ("18:15", "School gate", "Back at school")), (_ROAD, _LOST, _HEAT)),
)  # fmt: skip
_FIRE_LOG = (
    ("action", "Bell rang and all classes left the building."),
    ("update", "All classes counted at the assembly points."),
    ("decision", "Everybody may go back. Next time the new block uses the second staircase."),
)
_FIRE = "Fire drill at school today. Everybody is well and back in class. Nothing for you to do."
DRILLS = (
    Drill(20, "fire", "Fire drill, first term", _FIRE, _FIRE_LOG),
    Drill(88, "evacuation", "Evacuation drill of the new block", _FIRE, _FIRE_LOG),
    Drill(118, "weather", "Heavy rain, school closes early",
          "Heavy rain is expected. School closes at 14:00 today. Buses leave at 14:10. Please fetch your child or "
          "answer in the app.\n\nகனமழை காரணமாகப் பள்ளி இன்று மதியம் 2:00 மணிக்கு முடிவடையும்.",
          (("decision", "School closes at 14:00."), ("action", "Drivers were called; buses are at the gate at 13:45."),
           ("update", "The last learner was fetched at 15:10.")), "real", False),
    Drill(165, "fire", "Fire drill, third term", _FIRE, _FIRE_LOG),
)  # fmt: skip
