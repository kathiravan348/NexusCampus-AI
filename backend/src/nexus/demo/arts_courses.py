"""Courses of the arts and science college (NEX-903): usual subject names, no syllabus of a real university."""

from dataclasses import replace

from nexus.demo.college import Courses, Degree
from nexus.demo.question_texts import SCHOOL_QUESTIONS

_ONE = "Tamil I@TAM; English I@ENG"
_TWO = "Tamil II@TAM; English II@ENG"
_COMMERCE = (
    f"{_ONE}; Financial Accounting; Business Organisation; Business Economics@ECO; Business Mathematics@MAT",
    f"{_TWO}; Corporate Accounting; Company Law; Banking; Business Statistics@MAT",
    "Cost Accounting; Income Tax; Auditing; Management Accounting; Entrepreneurship?; Project work*",
)
_COMPUTING = (
    f"{_ONE}; Programming in C; Digital Fundamentals; Discrete Mathematics@MAT; Programming Laboratory!CL1,CL2,CL3",
    f"{_TWO}; Java Programming; Data Structures; Statistics@MAT; Java Laboratory!CL2,CL3,CL1",
    "Database Systems; Computer Networks; Python Programming; Web Design?; Database Laboratory!CL3,CL1,CL2; Project "
    "work*",
)

_DEGREES = (
    Degree("BTA", "B.A. Tamil Literature", "B.A. Tamil", 2, "TAM", (
        "Modern Poetry; English I@ENG; Grammar of Sounds and Words; History of Tamil Nadu@HIS; Folk Literature",
        "Epics; English II@ENG; Grammar of Meaning; Inscriptions@HIS; Prose and Drama",
        "Sangam Literature; Literary Criticism; Comparative Literature; Journalism in Tamil?; Project work*"), 16_000),
    Degree("BEN", "B.A. English Literature", "B.A. English", 2, "ENG", (
        "Tamil I@TAM; British Prose; Poetry; Phonetics; Social History of England@HIS",
        "Tamil II@TAM; Drama; Indian Writing in English; Grammar and Usage; Literary Forms",
        "Shakespeare; American Literature; Women's Writing; Translation Studies?; Project work*"), 18_000),
    Degree("BEC", "B.A. Economics", "B.A. Economics", 1, "ECO", (
        f"{_ONE}; Microeconomics; Indian Economy; Statistics for Economists@MAT",
        f"{_TWO}; Macroeconomics; Money and Banking; Agricultural Economics",
        "Public Finance; International Trade; Development Economics; Environmental Economics?; Project work*"), 16_000),
    Degree("BCM", "B.Com. General", "B.Com.", 2, "COM", _COMMERCE, 24_000),
    Degree("BCA", "B.C.A. Computer Applications", "B.C.A.", 2, "CSC", _COMPUTING, 34_000),
    Degree("BCS", "B.Sc. Computer Science", "B.Sc. CS", 2, "CSC", _COMPUTING, 34_000),
    Degree("BMA", "B.Sc. Mathematics", "B.Sc. Maths", 2, "MAT", (
        f"{_ONE}; Algebra; Calculus; Physics for Mathematicians@PHY",
        f"{_TWO}; Differential Equations; Vector Analysis; Statistics",
        "Real Analysis; Complex Analysis; Mechanics; Graph Theory?; Project work*"), 20_000),
    Degree("BPH", "B.Sc. Physics", "B.Sc. Physics", 1, "PHY", (
        f"{_ONE}; Properties of Matter; Heat; Mathematics for Physicists@MAT; Physics Laboratory I!PHL",
        f"{_TWO}; Optics; Electricity and Magnetism; Chemistry for Physicists@CHE; Physics Laboratory II!PHL",
        "Atomic Physics; Quantum Mechanics; Electronics; Solar Energy?; Physics Laboratory III!PHL; Project "
        "work*"), 24_000),
    Degree("BCH", "B.Sc. Chemistry", "B.Sc. Chemistry", 1, "CHE", (
        f"{_ONE}; General Chemistry; Organic Chemistry I; Physics for Chemists@PHY; Chemistry Laboratory I!CHL",
        f"{_TWO}; Inorganic Chemistry; Physical Chemistry I; Mathematics for Chemists@MAT; Chemistry Laboratory II!CHL",
        "Organic Chemistry II; Physical Chemistry II; Analytical Chemistry; Food Chemistry?; Chemistry Laboratory "
        "III!CHL; "
        "Project work*"), 24_000),
    Degree("BBA", "B.B.A. Business Administration", "B.B.A.", 2, "COM", (
        f"{_ONE}; Principles of Management; Accounting for Managers; Managerial Economics@ECO",
        f"{_TWO}; Marketing; Human Resources; Business Law",
        "Financial Management; Operations; Business Strategy; Digital Marketing?; Project work*"), 30_000),
    Degree("ECM", "B.Com. General, shift II", "B.Com. (shift II)", 2, "COM", _COMMERCE, 32_000, week="evening"),
    Degree("ECA", "B.C.A. Computer Applications, shift II", "B.C.A. (shift II)", 1,
        "CSC", _COMPUTING, 42_000, week="evening"),
    Degree("EEN", "B.A. English Literature, shift II", "B.A. English (shift II)", 1, "ENG", (
        "Tamil I@TAM; British Prose; Poetry; Phonetics; Social History of England@HIS",
        "Tamil II@TAM; Drama; Indian Writing in English; Grammar and Usage; Literary Forms",
        "Shakespeare; American Literature; Women's Writing; Translation Studies?; Project "
        "work*"), 26_000, week="evening"),
    Degree("MTA", "M.A. Tamil Literature", "M.A. Tamil", 1, "TAM", (
        "Tolkappiyam; Sangam Poetry; Modern Fiction; Research Methods; Epigraphy@HIS",
        "Literary Theory; Diaspora Literature?; Seminar; Thesis*"), 18_000, 40, 20),
    Degree("MEN", "M.A. English Literature", "M.A. English", 1, "ENG", (
        "Chaucer to Milton; The Modern Age; Linguistics; Research Methods; Post-colonial Writing",
        "Critical Theory; Film and Literature?; Seminar; Thesis*"), 20_000, 40, 20),
    Degree("MCM", "M.Com. Commerce", "M.Com.", 1, "COM", (
        "Advanced Accounting; Business Finance; Marketing of Services; Research Methods; Quantitative Techniques@MAT",
        "Security Analysis; Goods and Services Tax?; Seminar; Thesis*"), 24_000, 40, 20),
    Degree("MMA", "M.Sc. Mathematics", "M.Sc. Maths", 1, "MAT", (
        "Abstract Algebra; Measure Theory; Topology; Numerical Analysis; Research Methods",
        "Functional Analysis; Cryptography?; Seminar; Thesis*"), 24_000, 40, 20),
    Degree("MCS", "M.Sc. Computer Science", "M.Sc. CS", 1, "CSC", (
        "Design of Algorithms; Advanced Java; Data Mining; Research Methods; Data Mining Laboratory!CL1,CL2",
        "Machine Learning; Cloud Computing?; Seminar; Thesis*"), 40_000, 40, 20),
    Degree("MCH", "M.Sc. Chemistry", "M.Sc. Chemistry", 1, "CHE", (
        "Stereochemistry; Quantum Chemistry; Spectroscopy; Research Methods; Advanced Chemistry Laboratory!CHL",
        "Polymer Chemistry; Medicinal Chemistry?; Seminar; Thesis*"), 34_000, 40, 20),
)  # fmt: skip
DEGREES = tuple(replace(one, week="morning") if one.week == "college" else one for one in _DEGREES)
COURSES = Courses(DEGREES)

QUESTIONS = {
    "TAM": SCHOOL_QUESTIONS["TAM"],
    "ENG": SCHOOL_QUESTIONS["ENG"],
    "MAT": SCHOOL_QUESTIONS["MAT"],
    "PHY": SCHOOL_QUESTIONS["PHY"],
    "CHE": SCHOOL_QUESTIONS["CHE"],
    "COM": (
        "Which account shows gross profit?|trading account|cash account|capital account|suspense account",
        "Goods bought on credit are recorded in the|purchases book|cash book|sales book|bills book",
        "A bill of exchange is drawn by the|seller|buyer|bank|auditor",
        "Which of these is a current asset?|stock of goods|building|machine|goodwill",
    ),
    "CSC": (
        "How many bits are in a byte?|8|4|16|32",
        "Which key names each row of a table uniquely?|primary key|foreign key|sort key|index",
        "Which structure works first in, first out?|queue|stack|tree|graph",
        "Which of these is an operating system?|Linux|Python|HTML|SQL",
    ),
    "ECO": (
        "When the price of a good rises, the demand usually|falls|rises|stays|doubles",
        "The central bank of India is the|Reserve Bank of India|State Bank of India|Ministry of Finance|NITI Aayog",
        "A general rise in prices is called|inflation|deflation|subsidy|surplus",
        "GDP counts the goods and services made in|one year|one day|ten years|one month",
    ),
    "HIS": (
        "The Brihadisvara temple at Thanjavur was built by|Rajaraja I|Karikala|Mahendravarman I|Pulakeshin II",
        "India became independent in|1947|1950|1942|1935",
        "Inscriptions are studied in|epigraphy|geology|botany|astronomy",
        "Mamallapuram was a port of the|Pallavas|Mughals|Hoysalas|Marathas",
    ),
}  # fmt: skip
