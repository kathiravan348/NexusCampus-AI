"""Sick room, behaviour and counselling of the Matric school (NEX-911): invented texts, mild on purpose."""

from nexus.demo.campus_plan import Allergy, Complaint, Medicine

COMPLAINTS = (
    Complaint("Headache", "Rested in a quiet room and drank water. Better after 20 minutes.", "returned_to_class", 8),
    Complaint("Stomach ache", "Had not eaten in the morning. Given a banana and water.", "returned_to_class", 6),
    Complaint("Fever, 38.4 degrees", "Lay down until a parent came.", "sent_home", 4),
    Complaint("Cough and cold", "No fever. Asked to drink warm water.", "returned_to_class", 5),
    Complaint("Feels dizzy after sports", "Sat in the shade and drank water with salt and sugar.", "rested", 3),
    Complaint("Small cut on the finger", "Cleaned and covered with a plaster.", "returned_to_class", 5),
    Complaint("Toothache", "Advised the family to see a dentist this week.", "referred", 1),
    Complaint("Itchy eyes", "Washed with clean water. Family told to see a doctor if it stays.", "referred", 1),
)
MEDICINES = (
    Medicine("Antibiotic syrup", "5 ml", "oral", "with_meals", "After lunch. Finish the whole course."),
    Medicine("Inhaler for asthma", "2 puffs", "inhaled", "as_needed", "Only when breathing is hard. Tell the family."),
    Medicine("Iron tablet", "1 tablet", "oral", "with_meals", "With lunch, not with milk."),
    Medicine("Cream for eczema", "Thin layer", "topical", "daily", "On the elbows after washing hands."),
)
ALLERGIES = (
    Allergy("Peanuts", "severe", "Swelling of the lips and a rash.", ("peanuts",)),
    Allergy("Cashew and other nuts", "moderate", "Rash on the arms.", ("tree_nuts",)),
    Allergy("Egg", "moderate", "Stomach ache and a rash.", ("eggs",)),
    Allergy("Milk", "mild", "Stomach ache.", ("milk",)),
    Allergy("Dust", "mild", "Sneezing and red eyes."),
    Allergy("Prawns", "moderate", "Itching in the mouth.", ("crustaceans",)),
)
#: Place, what happened, injury.
ACCIDENTS = (
    ("Playground", "Fell while running and grazed the knee.", "minor"),
    ("Staircase of the new block", "Slipped on the last step.", "minor"),
    ("Corridor", "Two learners bumped into each other.", "none"),
    ("Playground", "Twisted the ankle at kho-kho. Cold pack for 20 minutes.", "needs_treatment"),
    ("Classroom", "Caught a finger in the door of the cupboard.", "minor"),
)
PRAISE = (
    ("Helping others", "Helped a new learner to find the way."),
    ("Class work", "Explained the sum to the whole row."),
    ("Homework", "Handed in all homework of the month on time."),
    ("Cleanliness", "Kept the classroom clean without being asked."),
    ("Honesty", "Brought a lost purse to the office."),
    ("Teamwork", "Led the group well in the science project."),
    ("Reading", "Read aloud in the morning assembly."),
)
WARNINGS = (
    ("Late to class", "Came late after the break twice this week."),
    ("Homework missing", "Homework not done for the third time."),
    ("Phone in class", "Used a phone during the lesson."),
    ("Uniform", "Came without the uniform."),
    ("Noise", "Talked during the test."),
)
INCIDENTS = (
    ("Playground", "low", "A quarrel over whose turn it was at the swing.", "Both said sorry. We talked in class."),
    ("Classroom", "low", "Paper balls were thrown during the lesson.", "The learner cleaned the room after class."),
    ("Bus stop", "medium", "Two learners pushed each other in the queue.", "Both families were called in."),
    ("Corridor", "medium", "A window was broken with a ball.", "The family pays for the glass."),
    (
        "Playground",
        "medium",
        "Name-calling between two groups.",
        "Talk with the counsellor; the class agreed on rules.",
    ),
)
TALKS = (
    "Worried about the coming exams. We made a study plan with breaks.",
    "The plan works well. Sleeps better.",
    "Doing well. No more talks planned; the door stays open.",
    "Finds it hard to make friends after changing school. Joins a club next week.",
    "Unsure which group to choose for Class 11. We looked at the subjects together.",
)
CASES = (
    ("neglect", "early_help", (
        ("concern", "Came without lunch several times in two weeks."),
        ("meeting", "Talked with the mother. The father has lost his job."),
        ("action", "Lunch plan at no cost until the end of the term."),
        ("outcome", "The family is doing better. Closed with everyone's agreement."),
    )),
    ("online", "concern", (
        ("concern", "Received unkind messages in a chat group."),
        ("action", "The learner left the group. The families of those involved were told."),
        ("outcome", "No new messages for six weeks."),
    )),
    ("emotional", "early_help", (
        ("concern", "Has become very quiet since the summer."),
        ("meeting", "First talk with the counsellor and an aunt."),
        ("action", "A talk every two weeks."),
    )),
    ("other", "concern", (
        ("concern", "Often tired in the first lesson; helps in the family's shop until late."),
        ("meeting", "The family agreed on a fixed bedtime."),
        ("action", "Class teacher looks at it again in a month."),
    )),
    ("online", "concern", (
        ("concern", "A stranger wrote to the learner in a game."),
        ("action", "The contact was blocked. Class talk on staying safe online."),
    )),
)  # fmt: skip
