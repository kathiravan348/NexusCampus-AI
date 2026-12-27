"""What the generators call things in a school → what an academy calls them (NEX-906)."""

from nexus.demo import college

#: Where a school is really meant, the word stays.
_KEEP = ("Government school", "beside school", "School exam", "school exams", "Hall tickets")

WORDS = {
    **college.WORDS,
    **{one: one for one in _KEEP},
    "School": "Academy", "school": "academy", "College": "Academy", "college": "academy",
    "Class teacher": "Batch teacher", "class teacher": "batch teacher", "Playground": "Yard", "playground": "yard",
    "primary block": "first floor", "maths marks": "marks of the last mock", "Class 10 and 12": "the last batches",
    "Class 12": "the last batch", "Parents of Class 5": "Parents of the NEET batches",
    "design project": "study plan", "science project": "study plan",
    "a academy": "an academy", "a school": "an academy",
    "Professor and head of department": "Senior teacher and subject head", "Assistant professor": "Teacher",
    "Assistant professor, shift II": "Teacher, evening batches", "Shift II": "Evening batches",
    "Departments": "Subjects", "departments": "subjects", "Laboratory instructor": "Computer assistant",
    "Laboratories": "Test centres", "laboratories": "test centres", "Laboratory": "Test centre",
    "laboratory": "test centre", "Laboratory staff": "Test centre staff", "Bus staff": "Door staff",
    "Canteen staff": "Front desk", "Bus staff, morning and evening": "Early and late",
    "Paid the bus fee, but moved close to the school.": "Paid twice.",
    "Bus no longer needed from this month.": "Moved to another batch.",
    "Lectures and laboratories, 14 hours a week.": "Lessons and doubt hours, 24 hours a week.",
    "faculty post": "teaching post", "Canteen": "Tea corner", "canteen": "tea corner",
    "Furniture, equipment and buses": "Furniture and equipment", "equipment and buses": "equipment",
    "Headphones for the language laboratory": "Headphones for the test centre",
    "Diesel for the buses": "Diesel for the generator", "a laboratory manual": "solved papers",
    "for the first year": "for beginners", "second semester": "second half", "first semester": "first half",
    "Evacuation drill of the laboratories": "Evacuation drill of the test centres",
    "The laboratories shut the gas first next time.": "The test centres switch off first next time.",
    "Buses leave at 14:10.": "Please fetch your son or daughter.",
    "Students of the hostel stay in.": "The reading room stays open until 15:00.",
    "Buses are at the gate at 13:45.": "All batches were told at 13:45.",
    "The last bus left at 14:25.": "The last student left at 14:25.", "Needs the bus": "Needs a place in the day batch",
    "Sports ground": "Lecture hall", "sports ground": "reading room", "Sports": "Timetable", "Buses": "Doubt desk",
    "The bus is often ten minutes late.": "The doubt desk is full on Mondays.",
    "Bus drives too fast": "Two-wheelers at the gate",
    "The bus drove fast near the temple street.": "Two-wheelers block the gate in the evening.",
    "Played hard and fair for the school.": "Worked hard and helped the batch.",
    "New equipment for the laboratories": "New computers for the test centre",
    "Report on the buses": "Report on the mocks",
    "Insurance of the buses and the building": "Insurance of the building", "Safety and buses": "Safety and fire exits",
    "Give every bus a second attendant in the rain months.": "Keep the reading room open until 21:00 before exams.",
    "Food in the canteen": "The reading room", "Goods for the laboratory": "Goods for the test centre",
}  # fmt: skip
