"""Exams, notices and messages of the Matric school (NEX-897); exam names and grades from `DEMO-DATA.md`, a draft."""

from nexus.demo.institutions import Exam, News, Talk

#: The weights of a year add up to 100.
EXAMS = (
    Exam("UT1", "Unit test 1", term=0, week=6, marks=50, weight=10, start="09:00", end="10:30"),
    Exam("QTR", "Quarterly exam", term=0, marks=100, weight=20, start="10:00", end="13:00", official=True),
    Exam("UT2", "Unit test 2", term=1, week=6, marks=50, weight=10, start="09:00", end="10:30"),
    Exam("HLF", "Half-yearly exam", term=1, marks=100, weight=20, start="10:00", end="13:00", official=True),
    Exam("UT3", "Unit test 3", term=2, week=4, marks=50, weight=10, start="09:00", end="10:30"),
    Exam("ANN", "Annual exam", term=2, marks=100, weight=30, start="10:00", end="13:00", official=True, promotes=True),
)
_BANDS = (
    ("A1", "Outstanding", 91, 10),
    ("A2", "Excellent", 81, 9),
    ("B1", "Very good", 71, 8),
    ("B2", "Good", 61, 7),
    ("C1", "Fair", 51, 6),
    ("C2", "Average", 41, 5),
    ("D", "Pass", 35, 4),
    ("E", "Needs to improve", 0, 0),
)
BANDS = tuple(
    {"code": code, "label": label, "minPercent": low, "maxPercent": high, "gradePoint": point}
    for (code, label, low, point), high in zip(_BANDS, (100, *(band[2] for band in _BANDS)), strict=False)
)
#: Day of the school year on which each one goes out, every year.
NOTICES = (
    News(
        1,
        "Welcome to the new school year",
        "Welcome back! Classes begin at 9:00. Please send the filled health form "
        "with your child this week.\n\nபுதிய கல்வியாண்டிற்கு உங்களை வரவேற்கிறோம். பள்ளி காலை 9:00 மணிக்குத் தொடங்கும்.",
    ),
    News(
        9,
        "Bus rules",
        "Please be at the stop five minutes early. Children up to Class 5 are handed over only to a known adult.",
        "guardian",
    ),
    News(16, "Lesson plans for Term 1", "Please hand in the lesson plans of your classes by Friday.", "teacher"),
    News(24, "Uniform and ID card", "From next week every learner wears the full uniform and the ID card."),
    News(
        37, "Library hours", "The library is open until 4:30 from Monday to Friday. Two books at a time, for two weeks."
    ),
    News(
        52,
        "Free eye check-up",
        "Doctors check the eyes of Classes 1 to 5 next Tuesday. Please send your child's "
        "glasses.\n\nஅடுத்த செவ்வாய்க்கிழமை 1 முதல் 5 வகுப்பு வரை கண் பரிசோதனை நடைபெறும்.",
        "PRI",
    ),
    News(
        66,
        "Science exhibition",
        "Teams of Classes 6 to 10 may enter until Friday. Give your idea to your science teacher.",
        "MID HIGH",
    ),
    News(
        80,
        "Training day for teachers",
        "The training on question papers is on Saturday at 2:00 in the seminar hall.",
        "teacher",
    ),
    News(
        103,
        "Fees of the next term",
        "The invoice of the next term is in the app. The office is open until 4:00 for any question.",
        "guardian",
    ),
    News(
        128,
        "Rain and school buses",
        "On days of heavy rain the buses may be late. You see the message in the app "
        "first.\n\nகனமழை நாட்களில் பேருந்துகள் தாமதமாகலாம்.",
    ),
    News(144, "Sports day", "Sports day is on the last Saturday of the month at 8:30. Parents are welcome."),
    News(
        158,
        "Career guidance for Class 12",
        "Two former learners talk about college admission on Thursday, period 7.",
        "HSC",
    ),
    News(
        171,
        "Marks of the unit test",
        "The marks are in the app. Please talk to the class teacher if you have a question.",
        "guardian",
    ),
    News(
        178,
        "Special classes before the exam",
        "Classes 10 and 12 have special classes at 4:15 from Monday on. The late bus leaves at 5:30.",
        "10 12",
        acknowledge=True,
    ),
    News(214, "Annual day", "Annual day is next month. Names for dance, drama and music go to the class teacher."),
    News(
        262,
        "Question papers",
        "Please give the question papers of the annual exam to the exam office by Friday.",
        "teacher",
    ),
    News(
        296,
        "Books for the next year",
        "The list of books is ready. Old books in good condition can be given to the library.",
    ),
)
#: What a guardian and the class teacher write to each other, in turns; the guardian begins.
TALKS = (
    Talk(
        "Homework in Mathematics",
        (
            "Good evening. {child} needs two hours for the maths homework. Is that usual?",
            "Good evening. It should take 40 minutes. I will show the short way again tomorrow.",
            "Thank you, that helps a lot.",
        ),
    ),
    Talk(
        "Leave for a family function",
        (
            "We have a function in our village on Friday. I sent the leave request in the app.",
            "I have seen it and approved it. Please copy the notes from a friend.",
        ),
    ),
    Talk(
        "Seat in the classroom",
        (
            "{child} has new glasses. Could the seat be nearer to the board for some weeks?",
            "Of course. From tomorrow it is the second row.",
            "மிக்க நன்றி.",
            "Please tell me if the headache comes back.",
        ),
    ),
    Talk(
        "Marks of the unit test",
        (
            "I saw the marks in the app. How can we help at home?",
            "Reading aloud for ten minutes each evening is the best help. The rest is going well.",
            "We will do that. Thank you.",
        ),
    ),
    Talk(
        "Water bottle",
        (
            "{child} forgot the blue water bottle in class today.",
            "I found it. It is on my table.",
        ),
    ),
    Talk(
        "வீட்டுப்பாடம்",
        (
            "வணக்கம். இன்று வீட்டுப்பாடம் என்ன என்று தெரியவில்லை. தயவு செய்து சொல்லுங்கள்.",
            "வணக்கம். செயலியில் 'Assignments' பக்கத்தில் இருக்கிறது.",
            "பார்த்துவிட்டேன், நன்றி.",
        ),
    ),
    Talk("Extra help before the exam", ("Is there a help hour for {child} before the half-yearly exam?",)),
)
