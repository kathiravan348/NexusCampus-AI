"""Homework of the Matric school (NEX-897): what the teachers set, and what learners and teachers write about it."""

from nexus.demo.institutions import Task

#: Program and subject, or the subject alone for every other class.
HOMEWORK: dict[str, tuple[Task, ...]] = {
    "PRI:TAM": (
        Task("உயிர்மெய் எழுத்துகள்", "பத்து உயிர்மெய் எழுத்துகளை எழுதி, ஒவ்வொன்றுக்கும் ஒரு சொல் எழுதுக."),
        Task("என் வீடு", "உங்கள் வீட்டைப் பற்றி ஐந்து வரிகள் எழுதுக."),
        Task("எதிர்ச்சொல்", "பகல், பெரிய, உயரம், இனிப்பு, வேகம் ஆகிய சொற்களுக்கு எதிர்ச்சொல் எழுதுக."),
        Task("படம் பார்த்து எழுதுக", "சந்தையின் படத்தைப் பார்த்து நீங்கள் காண்பதை ஆறு வரிகளில் எழுதுக."),
    ),
    "PRI:ENG": (
        Task("My best friend", "Write six sentences about your best friend. Start each one with a capital letter."),
        Task("Naming words", "Find ten naming words in your home and write each one in a sentence."),
        Task("One and many", "Write the plural of: child, box, leaf, mango, baby, foot, bus, tooth."),
        Task("Read aloud", "Read the story of this week aloud at home. Write the names of the people in it."),
    ),
    "PRI:MAT": (
        Task("Addition with carrying", "Do ten sums from the worksheet. Show the carried number."),
        Task("Tables of 6 and 7", "Learn both tables, then write them once without looking."),
        Task("Shopping list", "Buy three things for less than 100 rupees. Write the prices, the total and the change."),
        Task("Shapes at home", "Find two circles, two squares and two rectangles at home. Draw and name them."),
    ),
    "PRI:SCI": (
        Task("Parts of a plant", "Draw a plant and name its root, stem, leaf, flower and fruit."),
        Task("Living or not", "Make two lists of eight things around you: living and non-living."),
        Task("Water in our house", "Where does your family use water? Write three ways to save it."),
        Task("My plate", "Draw your lunch. Which food gives energy, and which helps you to grow?"),
    ),
    "PRI:SOC": (
        Task("Way to school", "Draw a map of your way to school with four places you pass."),
        Task("People who help us", "Write two sentences each about four people who help our street."),
        Task("Festivals", "Which festivals does your street celebrate? Write about one of them."),
        Task("Our district", "Name two rivers, two temples and two markets of our district."),
    ),
    "TAM": (
        Task("திருக்குறள்", "இவ்வார மூன்று குறள்களை எழுதி, ஒவ்வொன்றின் பொருளையும் உங்கள் சொற்களில் எழுதுக."),
        Task("கடிதம்", "நூலகத்திற்குப் புதிய நூல்கள் கேட்டுத் தலைமையாசிரியருக்கு ஒரு கடிதம் எழுதுக."),
        Task("கட்டுரை: நீரின்றி அமையாது உலகு", "முன்னுரை, மூன்று பத்திகள், முடிவுரை என ஒரு கட்டுரை எழுதுக."),
        Task("இலக்கணம்: வேற்றுமை", "ஒவ்வொரு வேற்றுமை உருபுக்கும் இரண்டு எடுத்துக்காட்டுகள் எழுதுக."),
    ),
    "ENG": (
        Task("Letter to the editor", "Write about the traffic near our school. 120 to 150 words."),
        Task("Reported speech", "Change the ten sentences of the worksheet into reported speech."),
        Task("Summary", "Read the passage and write a summary in one third of its length."),
        Task(
            "Character sketch", "Describe the main person of the story in 100 words, with two examples of what they do."
        ),
    ),
    "MAT": (
        Task("Practice set A", "Solve questions 1 to 8. Write every step."),
        Task("Word problems", "Solve the five problems. Write what is given and what is asked first."),
        Task("Graph work", "Plot both lines on one graph and read where they meet. Check it by calculation."),
        Task("Revision before the test", "Choose six questions you found hard and solve them again."),
    ),
    "SCI": (
        Task("Light and mirrors", "Draw the path of light for a plane and a concave mirror. Name every part."),
        Task("Acids at home", "Test five things from the kitchen with turmeric paper. Write a table of what you see."),
        Task("The cell", "Draw a plant cell and an animal cell. Write three differences."),
        Task("Simple circuit", "Draw a circuit with two lamps in series and in parallel. When do they shine brighter?"),
    ),
    "SOC": (
        Task("Map work", "Mark the main rivers, ports and hill ranges of Tamil Nadu on the map."),
        Task("Freedom movement", "Write about two people from Tamil Nadu who took part in it. 100 words each."),
        Task("Local government", "What does our corporation do for us? List six services and who pays for them."),
        Task("Rainfall", "Draw a bar chart of the monthly rainfall in the table. When does the monsoon come?"),
    ),
    "PHY": (
        Task("Numericals: motion", "Solve the six problems. Draw a velocity-time graph for the last two."),
        Task("Electric field", "Derive the field on the axis of a dipole and solve the two problems."),
        Task("Practical record", "Write up the experiment of this week with the sources of error."),
    ),
    "CHE": (
        Task("Balancing equations", "Balance the ten equations. Name the type of each reaction."),
        Task("Periodic trends", "Explain how radius and ionisation energy change across a period and down a group."),
        Task("Practical record", "Write up the salt analysis of this week with every test and result."),
    ),
    "BIO": (
        Task("Diagram practice", "Draw and label the human heart. Show the way of the blood with arrows."),
        Task("Inheritance", "Solve the four crosses. Write the ratio of the first and second generation."),
        Task("Plant tissues", "Compare simple and complex tissues in a table with two examples each."),
    ),
    "CSC": (
        Task("Loops in Python", "Write a program that prints the multiples of 7 below 200. Explain each line."),
        Task("Functions", "Write a function that says whether a word reads the same from both ends."),
        Task("Tables and queries", "Write five SQL queries for the library table: list, count, sort, filter and join."),
    ),
    "ACC": (
        Task("Journal entries", "Pass the entries for the twelve transactions of the shop."),
        Task("Trial balance", "Prepare the trial balance and find the two mistakes in the ledger."),
        Task("Depreciation", "Work out four years of depreciation by both methods and compare them."),
    ),
    "COM": (
        Task("Kinds of business", "Compare a sole trader, a partnership and a company in a table."),
        Task("Visit to a bank", "Which services does a branch near you offer? Write about four of them."),
        Task("Consumer rights", "Describe a case from daily life and the right that helps the buyer."),
    ),
    "ECO": (
        Task("Demand curve", "Draw the curve from the table and explain two reasons why it may shift."),
        Task("National income", "Explain the three ways to measure it, with one example each."),
        Task("Prices in our market", "Note the price of five vegetables on three days. Why did they change?"),
    ),
    "BMA": (
        Task("Ratio and percentage", "Solve questions 1 to 10. Write every step."),
        Task("Averages", "Find mean, median and mode of the marks in the table."),
        Task("Interest", "Compare simple and compound interest on 10,000 rupees for three years."),
    ),
}
ANSWERS = (
    "Finished in my notebook. I was not sure about the last question.",
    "I have done all of it. My father checked it with me.",
    "Done. I will bring the notebook tomorrow.",
    "I did all questions, and question 4 in two different ways.",
    "Completed. Please tell me if my last answer is right.",
    "Here is my work. I wrote it once more to make it neat.",
    "I finished everything but the last part. Can you explain it once more in class?",
    "முடித்துவிட்டேன். கடைசிக் கேள்வி மட்டும் புரியவில்லை.",
    "எல்லாவற்றையும் எழுதிவிட்டேன். நன்றி.",
)
#: From this many of ten marks on.
COMMENTS = (
    (9, ("Excellent, and very neat.", "Very good. Every step is there.")),
    (7, ("Good work. Check your spelling once more.", "Good. Write the unit with each answer.")),
    (5, ("You are on the right way. Look at my notes in the notebook.", "Read the question twice before you begin.")),
    (0, ("Please do it once more and see me in the break.", "Come to the help hour on Saturday.")),
)
