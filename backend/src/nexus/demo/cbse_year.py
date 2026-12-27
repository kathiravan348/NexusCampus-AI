"""Exams, grades, homework and questions of the CBSE school (NEX-899): invented, no expert has checked them."""

from nexus.demo.institutions import Exam, Task
from nexus.demo.matric_homework import HOMEWORK as SCHOOL_HOMEWORK
from nexus.demo.question_texts import SCHOOL_QUESTIONS

#: The weights of a year add up to 100.
EXAMS = (
    Exam("PT1", "Periodic test 1", term=0, week=6, marks=40, weight=10, start="09:00", end="10:30"),
    Exam("TR1", "Term 1 exam", term=0, marks=80, weight=25, start="10:00", end="13:00", official=True),
    Exam("PT2", "Periodic test 2", term=1, week=6, marks=40, weight=10, start="09:00", end="10:30"),
    Exam("TR2", "Term 2 exam", term=1, marks=80, weight=20, start="10:00", end="13:00", official=True),
    Exam("ANN", "Annual exam", term=2, marks=80, weight=35, start="10:00", end="13:00", official=True, promotes=True),
)
_BANDS = (
    ("A1", "Outstanding", 91, 10),
    ("A2", "Excellent", 81, 9),
    ("B1", "Very good", 71, 8),
    ("B2", "Good", 61, 7),
    ("C1", "Fair", 51, 6),
    ("C2", "Average", 41, 5),
    ("D", "Pass", 33, 4),
    ("E", "Needs to improve", 0, 0),
)
BANDS = tuple(
    {"code": code, "label": label, "minPercent": low, "maxPercent": high, "gradePoint": point}
    for (code, label, low, point), high in zip(_BANDS, (100, *(band[2] for band in _BANDS)), strict=False)
)
HOMEWORK = {
    **SCHOOL_HOMEWORK,
    "HIN": (
        Task("मेरा विद्यालय", "अपने विद्यालय के बारे में आठ वाक्य लिखिए।"),
        Task("पत्र लेखन", "अपने मित्र को छुट्टियों के बारे में एक पत्र लिखिए।"),
        Task("विलोम शब्द", "दिन, बड़ा, ऊँचा, मीठा और तेज़ के विलोम शब्द लिखिए।"),
        Task("कहानी", "इस सप्ताह की कहानी पढ़कर उसका सार पाँच वाक्यों में लिखिए।"),
    ),
    "BST": (
        Task("Functions of management", "Take a shop you know. Give one example of planning, organising and control."),
        Task("Marketing mix", "Choose a product and describe its price, place and promotion in 150 words."),
        Task("Case study", "Read the case and answer the four questions. Quote the lines that helped you."),
        Task("Consumer rights", "List five rights of a consumer with an example of each."),
    ),
    "APM": (
        Task("Percentages and interest", "Solve questions 1 to 6. Show the formula you use."),
        Task("Index numbers", "Work out the price index of five goods for two years."),
        Task("Straight lines", "Plot cost and income and read the point where they meet."),
        Task("Averages", "Collect ten prices at home. Find mean, median and mode."),
    ),
    "INF": (
        Task("Tables with pandas", "Read the file of marks and print the average of each subject."),
        Task("Three queries", "Write three SQL queries for the table of books."),
        Task("Safe online", "Write one page on strong passwords and shared devices."),
        Task("A bar chart", "Draw a bar chart of the rainfall of six months with Python."),
    ),
    "HIS": (
        Task("Source work", "Read the inscription in translation. What does it tell about trade?"),
        Task("Timeline", "Draw a timeline of the freedom movement from 1905 to 1947 with ten events."),
        Task("Harappan towns", "Compare the plan of two towns in a table."),
        Task("A place near us", "Write about the history of one building in our district."),
    ),
    "POL": (
        Task("Fundamental rights", "Choose two rights and give an example from daily life for each."),
        Task("Union and states", "Make a table of five subjects of each list."),
        Task("Election", "Explain in 150 words how a member of parliament is elected."),
        Task("Debate notes", "Collect three reasons for and three against a voting age of 16."),
    ),
    "GEO": (
        Task("Map work", "Mark five rivers, five ports and three passes on the outline map."),
        Task("Climate graph", "Draw the climate graph of our city from the table."),
        Task("Land use", "Walk along your street and draw how the land is used."),
        Task("Population", "Explain the pyramid of the worksheet in 120 words."),
    ),
}
QUESTIONS = {
    **SCHOOL_QUESTIONS,
    "HIN": (
        "'दिन' का विलोम शब्द क्या है?|रात|सुबह|शाम|दोपहर",
        "'लड़का' का बहुवचन क्या है?|लड़के|लड़की|लड़कियाँ|लड़कों ने",
        "'सुंदर फूल' में विशेषण कौन सा है?|सुंदर|फूल|दोनों|कोई नहीं",
        "हिंदी किस लिपि में लिखी जाती है?|देवनागरी|रोमन|गुरुमुखी|तमिल",
    ),
    "BST": SCHOOL_QUESTIONS["COM"],
    "APM": SCHOOL_QUESTIONS["BMA"],
    "INF": SCHOOL_QUESTIONS["CSC"],
    "HIS": (
        "In which year did the Quit India Movement begin?|1942|1920|1930|1947",
        "Which town had the Great Bath?|Mohenjo-daro|Lothal|Kalibangan|Dholavira",
        "Who wrote the Arthashastra?|Kautilya|Kalidasa|Banabhatta|Megasthenes",
        "The Battle of Plassey was fought in|1757|1857|1657|1764",
    ),
    "POL": (
        "How many fundamental rights does the Constitution name today?|six|seven|five|ten",
        "Who appoints the Chief Justice of India?|the President|the Prime Minister|the Speaker|the Governor",
        "The upper house of the Parliament is the|Rajya Sabha|Lok Sabha|Vidhan Sabha|Gram Sabha",
        "The voting age in India is|18|21|16|25",
    ),
    "GEO": (
        "Which is the highest peak in the south of India?|Anamudi|Doddabetta|Mahendragiri|Agasthyamalai",
        "Black soil suits which crop best?|cotton|tea|rubber|coffee",
        "Tamil Nadu gets most of its rain from the|north-east monsoon|south-west monsoon|western winds|sea breeze",
        "The line at 23.5 degrees north is the|Tropic of Cancer|Equator|Tropic of Capricorn|Arctic Circle",
    ),
}
