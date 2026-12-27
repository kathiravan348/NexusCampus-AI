"""Test series, doubts and notices of the academy (NEX-906), a draft: marks and times are close to usual ones."""

from nexus.demo.academy_questions import QUESTIONS
from nexus.demo.institutions import Exam, News, Talk
from nexus.demo.prep_plan import Doubt, Prep, Series

_NEET = (("Physics", "PHY"), ("Chemistry", "CHE"), ("Botany", "BOT"), ("Zoology", "ZOO"))
_JEE = (("Physics", "PHY"), ("Chemistry", "CHE"), ("Mathematics", "MAT"))
_STATE = (("General Tamil", "TAM"), ("History and culture", "HIS"), ("Polity", "POL"), ("Geography and economy", "GEO"),
          ("Aptitude", "APT"))  # fmt: skip

PREP = Prep(
    series=(
        Series("NEET-F", "NEET foundation series", "NEET UG", ("NEW1",), _NEET, 4, 1, 60, every=4),
        Series("NEET", "NEET mock series", "NEET UG", ("NEW2", "NER1"), _NEET, 4, 1, 60),
        Series("JEE-F", "JEE foundation series", "JEE Main", ("JEW1",), _JEE, 4, 1, 45, every=4),
        Series("JEE", "JEE Main mock series", "JEE Main", ("JEW2", "JER1"), _JEE, 4, 1, 45),
        Series("TNPSC-1", "Group 1 and 2 mock series", "TNPSC Group 1 and 2", (
            "TNA1",), _STATE, 1.5, 0, 60, reports=False),
        Series("TNPSC-4", "Group 4 mock series", "TNPSC Group 4", ("TNB1",), _STATE, 1.5, 0, 60, reports=False),
    ),
    questions=QUESTIONS,
    doubts=(
        Doubt("PHY", "Why is the work done by the centripetal force zero, although the force is not zero?",
              "Work is force times the way in the direction of the force. Here both are at right angles.",
              "Draw the velocity and the force at one point: the angle is 90 degrees at every point, so W = F s cos "
              "90° = 0."),
        Doubt("CHE", "How do I find the hybridisation quickly in the exam?",
              "Count the sigma bonds and the lone pairs of the central atom: 4 is sp³, 3 is sp², 2 is sp.",
              "Right. Practise it with NH₃, BF₃, CO₂ and SF₆; for more than four count the d orbitals too."),
        Doubt("BOT", "I mix up mitosis and meiosis in the questions about chromosome numbers.",
              "Mitosis keeps the number, meiosis halves it in the first division.",
              "Make a table with both and fill in the number after each phase. Bring it on Saturday, we check it "
              "together."),
        Doubt("ZOO", "Which side of the heart has the thicker wall, and why?",
              "The left ventricle, because it pumps blood into the whole body.",
              "Yes, the left one. Look at the figure of the unit once more and note the pressures."),
        Doubt("MAT", "When may I use L'Hôpital's rule?",
              "Only when the limit has the form 0/0 or infinity/infinity.",
              "Check the form first, each time again. In question 14 the form is 1/0, so the rule does not fit."),
        Doubt("PHY", "In question 7 of the last mock I got half of the right answer.",
              "Check whether the resistors stand in parallel; their total is smaller than each of them.",
              "You added them as in a series circuit. Redraw the circuit with the two nodes marked."),
        Doubt("POL", "Is the right to property still a fundamental right?",
              "No. Since the 44th amendment it is a legal right in Article 300A.",
              "Correct. Learn the year too: 1978."),
        Doubt("APT", "Work problems take me three minutes each. Is there a shorter way?",
              "Take the LCM of the days as the whole work, then add the work of one day.",
              "With 6 and 3 days: whole work 6, one day 1 + 2 = 3, so two days. Ten of these each evening."),
        Doubt("TAM", "ஆகுபெயருக்கும் அன்மொழித்தொகைக்கும் என்ன வேறுபாடு?",
              "ஆகுபெயர் ஒரு சொல்லின் பெயர் மற்றொன்றுக்கு ஆகி வருவது; அன்மொழித்தொகை தொகைச் சொல்லின் புறத்தே பொருள் "
              "தருவது.",
              "சரி. இரண்டு எடுத்துக்காட்டுகளை எழுதி நாளை காட்டவும்."),
        Doubt("HIS", "How do I remember the order of the Chola kings?",
              "Write a line of time with the four best known kings first.",
              "Use the chart of unit 2. Learn one building or event with each name."),
    ),
    comments=(
        (85, "Among the best. Keep the pace and write one full test each week."),
        (60, "Steady progress. Time is lost in Physics; ten problems a day will help."),
        (35, "Knows the basics. Please look at the wrong answers again on the evening after the test."),
        (0, "Needs support. We have planned two doubt sessions a week."),
    ),
    shown="NEW2",
)  # fmt: skip

EXAMS = (
    Exam("RT1", "Review test 1", term=0, week=6, marks=100, weight=10, start="10:00", end="12:00"),
    Exam("RT2", "Review test 2", term=0, marks=100, weight=10, start="10:00", end="12:00"),
    Exam("FL1", "Full-length exam 1", term=1, marks=100, weight=30, start="10:00", end="13:00", official=True),
    Exam("RT3", "Review test 3", term=2, week=6, marks=100, weight=10, start="10:00", end="12:00"),
    Exam("FL2", "Full-length exam 2", term=2, marks=100, weight=40, start="10:00", end="13:00", official=True,
         promotes=True),
)  # fmt: skip
_BANDS = (("A+", "Ready for the exam", 85, 10), ("A", "Very good", 70, 9), ("B", "Good", 55, 8),
          ("C", "Needs practice", 40, 7), ("D", "Needs support", 0, 0))  # fmt: skip
BANDS = tuple(
    {"code": code, "label": label, "minPercent": low, "maxPercent": high, "gradePoint": point}
    for (code, label, low, point), high in zip(_BANDS, (100, *(band[2] for band in _BANDS)), strict=False)
)

NOTICES = (
    News(1, "Welcome to the new batches", "Day batches begin at 8:30, evening batches at 5:00. Collect the study "
         "material at the office.\n\nபுதிய வகுப்புகளுக்கு வரவேற்கிறோம்."),
    News(8, "How the mock series works", "A test every three weeks. The rank is in the app on the next day.",
         acknowledge=True),
    News(20, "Doubt desk", "The doubt desk is open from 1:15 to 4:30. Write your question down before you come."),
    News(41, "Question papers", "Please send forty checked questions for the next mock by Friday.", "teacher"),
    News(66, "Review test 1", "The syllabus is units 1 to 4. The seating plan is at the door."),
    News(92, "Scholarship test", "Who is among the first 20 of the next mock pays half of the next fee."),
    News(118, "Fee of the second part", "The invoice is in the app. The office is open until 7:00 in the evening."),
    News(131, "Heavy rain", "On days of heavy rain, look at the app before you leave home.\n\nகனமழை நாட்களில் "
         "செயலியைப் பார்க்கவும்."),
    News(152, "Talk by former students", "Three students of last year tell how they planned the last 90 days."),
    News(176, "Application for the entrance exams", "Check name, date of birth and photo twice before you pay."),
    News(205, "Sleep before the exam", "No new topics in the last week. Revise the short notes and sleep eight hours."),
)  # fmt: skip
TALKS = (
    Talk("Rank in the last mock", ("The rank of {child} fell this time. Should we worry?",
         "No. The test was on two new units. Please look at the trend over five tests.", "மிக்க நன்றி.")),
    Talk("School exam and classes", ("{child} has school exams next week. May {child} stay away?",
         "Yes, five days. The recorded lessons are in the app.")),
    Talk("Doubt session", ("Is there extra help in Physics?", "On Tuesday and Thursday at 7:30, with six students.")),
    Talk("Change of batch", ("Can {child} move to the day batch?", "From the first of the month. The office changes "
         "the fee.")),
)  # fmt: skip
ANSWERS = (
    "Done. 24 right out of 30 in 40 minutes.",
    "I marked the two questions I guessed.",
    "Finished. Question 12 took me too long.",
    "Attached with the steps. Please check number 5.",
    "முடித்துவிட்டேன். இரண்டு கேள்விகளில் சந்தேகம் உள்ளது.",
)
